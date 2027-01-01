// A page whose application runs in its tab opens without a network
// (statewalker/statewalker-root#1224): this ServiceWorker keeps the page and its build in this
// browser. The devkit's `buildWeb` bundles it as `build/offline.js`, behind the list of the build's
// files; the page registers it (core.shell.browser connection/offline.ts).
//
// Only the page of an application in the tab (`?host=browser`), and what it loads, comes from here:
// first from what is kept, so a page and its code are always of one version. Everything else goes to
// the server; without one, a page opens from here too.
//
// A new version is kept beside the one in use, and takes its place once no page uses that: when the
// last closes, or when the only one asks as it starts (`takeOver`).

/** The build's files, by their path beside this script, with their SHA-256 (base64). */
export interface KeptBuild {
  version: string;
  files: Record<string, string>;
}

/** What the page tells the worker: use the new version now, if no other page is open. */
export const TAKE_OVER = "statewalker:take-over";

/** What it needs of the worker's global scope. */
interface Client {
  id: string;
  url: string;
}
interface Extendable {
  waitUntil(work: Promise<unknown>): void;
}
export interface KeeperScope {
  location: { href: string };
  registration: { scope: string };
  caches: CacheStorage;
  clients: {
    get(id: string): Promise<Client | undefined>;
    matchAll(o: { type: "window"; includeUncontrolled: boolean }): Promise<readonly Client[]>;
    claim(): Promise<void>;
  };
  skipWaiting(): Promise<void>;
  fetch(request: Request | string, init?: RequestInit): Promise<Response>;
  addEventListener(type: string, listener: (event: never) => void): void;
}

/** Files too large to keep unasked (a search model): kept once the page has loaded them. */
const ON_USE = /^shipped\//;
/** Its name has its content's hash: the same in every version that has it. */
const SAME = /^chunks\/.*-[\w-]{8}\.\w+$/;
const PREFIX = "statewalker-page:";

const inTab = (url: string) => new URL(url).searchParams.get("host") === "browser";

export function keepPage(scope: KeeperScope, { version, files }: KeptBuild): void {
  const { caches, clients } = scope;
  const page = scope.registration.scope;
  // the applications of one origin, each in its own folder, keep their own
  const mine = `${PREFIX}${page}:`;
  const name = mine + version;
  /** The path of one of the build's files, or undefined. */
  const fileOf = (url: string): string | undefined => {
    const { origin, pathname } = new URL(url);
    const base = new URL(".", scope.location.href);
    if (origin !== base.origin || !pathname.startsWith(base.pathname)) return undefined;
    const path = decodeURIComponent(pathname.slice(base.pathname.length));
    return Object.hasOwn(files, path) ? path : undefined;
  };
  const urlOf = (path: string) => new URL(encodeURI(path), scope.location.href).href;

  const get = async (path: string): Promise<Response> => {
    const res = await scope.fetch(urlOf(path), {
      cache: "no-cache",
      integrity: `sha256-${files[path]}`,
    });
    if (!res.ok) throw new Error(`${path}: ${res.status}`);
    return res;
  };
  const install = async () => {
    const kept = await caches.open(name);
    const wanted = Object.keys(files).filter((path) => !ON_USE.test(path));
    const next = async () => {
      for (let path = wanted.shift(); path !== undefined; path = wanted.shift()) {
        const url = urlOf(path);
        if (await kept.match(url)) continue; // an install that was cut short
        const same = SAME.test(path) ? await caches.match(url) : undefined;
        await kept.put(url, same ?? (await get(path)));
      }
    };
    await Promise.all(Array.from({ length: 6 }, next));
    // as a tab asks for it: a server with no host of its own sends `/` elsewhere
    const index = await scope.fetch(`${page}?host=browser`, { cache: "no-cache" });
    if (!index.ok || index.redirected) throw new Error(`The page: ${index.status}`);
    await kept.put(page, index);
  };
  const activate = async () => {
    for (const other of await caches.keys())
      if (other.startsWith(mine) && other !== name) await caches.delete(other);
    await clients.claim();
  };

  /** The page itself, whatever its query says. */
  const isPage = (url: string) => {
    const { origin, pathname } = new URL(url);
    return origin + pathname === page || origin + pathname === `${page}index.html`;
  };
  const kept = async (key: string) => (await caches.open(name)).match(key);
  const file = async (path: string, request: Request, from: string): Promise<Response> => {
    const asker = await clients.get(from).catch(() => undefined);
    if (asker && !inTab(asker.url)) {
      const res = await scope.fetch(request).catch(() => undefined);
      const other = res ?? (await kept(urlOf(path)));
      return other ?? Response.error();
    }
    const here = await kept(urlOf(path));
    if (here) return here;
    const res = await get(path);
    const copy = res.clone();
    await (await caches.open(name)).put(urlOf(path), copy);
    return res;
  };

  const on = <E>(type: string, listener: (event: E) => void) =>
    scope.addEventListener(type, listener as (event: never) => void);
  on<Extendable>("install", (event) => event.waitUntil(install()));
  on<Extendable>("activate", (event) => event.waitUntil(activate()));
  on<Extendable & { data: unknown }>("message", (event) => {
    if (event.data !== TAKE_OVER) return;
    event.waitUntil(
      clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (open) => {
        if (open.filter((c) => c.url.startsWith(page)).length <= 1) await scope.skipWaiting();
      }),
    );
  });
  on<{ request: Request; clientId: string; respondWith(r: Promise<Response>): void }>(
    "fetch",
    (event) => {
      const { request } = event;
      if (request.method !== "GET" || request.headers.has("range")) return;
      if (request.mode === "navigate") {
        if (!isPage(request.url)) return;
        const here = async () => (await kept(page)) ?? scope.fetch(request);
        event.respondWith(inTab(request.url) ? here() : scope.fetch(request).catch(() => here()));
        return;
      }
      const path = fileOf(request.url);
      if (path !== undefined) event.respondWith(file(path, request, event.clientId));
    },
  );
}
