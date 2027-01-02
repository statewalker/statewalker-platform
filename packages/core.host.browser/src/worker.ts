// The browser host: CellB in the page's Dedicated Worker, running the application's Worker
// (src/hosts/entry-browser.ts, bundled by @statewalker/devkit.app.node beside this file as
// worker.js with its wrangler.json) with the same Durable Objects as on workerd and Node. Cells live
// in SQLite on OPFS (opfs-sahpool). An application's web/cellb-host.ts is one call:
//
//   import { serveBrowserHost } from "@statewalker/core.host.browser/worker";
//   serveBrowserHost({ name: "template" });
//
// The page (@statewalker/core.shell.browser) talks to it over the worker's messages:
//   { id, path, method, body, headers }  a request to the edge (@statewalker/core.host/edge); the reply
//                                         is { id, status, type, headers, body } (the response's
//                                         bytes); a request that throws is a 500
//   { id, path: "/auth/local", method: "POST", body: { user } }  answered here, { token }: the page
//                                         signs in as the owner of a runtime, without a login. The
//                                         platform is the page's own, and nothing but this page can
//                                         ask: the application's Worker has no such route
//   { id, connect: <runtime>, kind, token }  with a MessagePort: the runtime's WebSocket
//                                         (/runtimes/<user>/<name>/ws/<runtime|events|storage>)
//                                         relayed to the port. When the WebSocket closes (the
//                                         runtime started again), { closed: <id> } tells the page
// and it posts { ready: true } once the runtime runs, or { failed: <stack> }. Loaded with
// `?debug=1`, the Worker's DEBUG_API is "1": the debug routes answer.
//
// Source: @statewalker/cellb README, "A wrangler project in a browser worker". One worker per tab
// (an origin's tabs would share shards: cellb's joinProjectShards).

import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { browserProjectRuntime, PRIVATE_NETWORK } from "@statewalker/cellb/browser";
import { departureRoutes, departures, type MovingHost } from "@statewalker/core.host/moving";
import { connectionPath, PEOPLE } from "@statewalker/core.host/page";
import { isUserName } from "@statewalker/core.sdk/access/sign-in";
import { hex, issueToken } from "@statewalker/core.sdk/access/tokens";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { imageReader, moveLog } from "./moving.js";
import { shareOpfs } from "./opfs.js";

/** What the host needs of the worker's global scope (a Dedicated Worker's `self`). */
export interface WorkerScope {
  onmessage: ((e: { data: Record<string, unknown>; ports: readonly MessagePort[] }) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
}

export interface BrowserHostOptions {
  /**
   * The application's name in this origin's storage: its OPFS pool is `<name>`, its files
   * `<name>-files`. Two applications on one origin need two names, or they share their objects.
   */
  name: string;
  /** Where worker.js and wrangler.json are; by default the URL this worker was loaded from. */
  base?: string | URL;
  /** How many times to retry the pool a reload's previous worker still holds (every 250 ms). */
  attempts?: number;
  /** The worker's scope; `self` by default. */
  scope?: WorkerScope;
  /**
   * Runs once the Worker answers, before the page is told it is ready: given the Worker's fetch
   * and its gateway key (`AUTH_SECRET_KEY`), what this tab adds around it, such as a mesh
   * (`./mesh`'s `joinBrowserMesh`, statewalker-platform#369). A failure is the host's.
   */
  onStart?(host: { fetch(request: Request): Promise<Response>; secret: string }): Promise<void>;
}

/** How long the token of a tab's own page holds: longer than tabs live. */
const TAB_TTL = 365 * 86_400_000;

interface Socket {
  accept(): void;
  send(data: string): void;
  addEventListener(type: string, listener: (e: { data: unknown }) => void): void;
}

/** Takes the Web Lock of `pool` for the rest of this worker's life (released when it ends);
 * false if another worker still holds it after `ms`. Without Web Locks, true. */
export function holdPool(pool: string, ms: number): Promise<boolean> {
  const locks = (globalThis.navigator as Navigator | undefined)?.locks;
  if (!locks) return Promise.resolve(true);
  return new Promise((resolve) => {
    locks
      .request(`cellb-pool:${pool}`, { signal: AbortSignal.timeout(ms) }, () => {
        resolve(true);
        return new Promise<never>(() => {});
      })
      .catch(() => resolve(false));
  });
}

/** Whether `id` is the code id of a loaded Worker of the platform's own: an app runtime's
 * (core.host.workerd runtime-supervisor.ts, `[<owner>/<runtime>/]runtime@<repository version>`) or
 * an installed fragment's server half (fragment-supervisor.ts `codeIdOf`). What a fragment loads
 * has the fragment's own ids, or those behind its code id and a "/": a fragment built into the
 * application must not name one `<name>@<16 hex digits>`. */
export const isPlatformCode = (id: string): boolean =>
  /^(?:[^/@]+\/.+\/)?runtime@[0-9a-f]*$/.test(id) ||
  /^[a-z0-9][a-z0-9.-]*@[0-9a-f]{16}(?:\+loader)?$/.test(id);

/** Where an application's runtime keeps its cells and files in OPFS. */
export function storageOf(name: string): { pool: string; filesDir: string } {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name))
    throw new Error(`a browser host's name is [a-z0-9-], got "${name}"`);
  return { pool: name, filesDir: `${name}-files` };
}

/**
 * Runs the application's Worker in this Dedicated Worker and answers the page. It posts
 * `{ ready: true }` once requests are answered, or `{ failed }`; it never throws.
 */
export async function serveBrowserHost(options: BrowserHostOptions): Promise<void> {
  const scope = options.scope ?? (self as unknown as WorkerScope);
  try {
    const { pool, filesDir } = storageOf(options.name);
    shareOpfs();
    const base = new URL(options.base ?? (self as unknown as { location: URL }).location.href);
    const [config, bundle] = await Promise.all([
      fetch(new URL("./wrangler.json", base)).then((r) => r.json()),
      fetch(new URL("./worker.js", base)).then((r) => r.text()),
    ]);
    if (base.searchParams.get("debug") === "1") config.vars = { ...config.vars, DEBUG_API: "1" };
    // the application's shipped files, where the build put them: beside this worker
    if (config.vars?.SHIPPED_URL)
      config.vars.SHIPPED_URL = new URL(config.vars.SHIPPED_URL, base).href;
    // The gateway's key pair, made in this tab for its platform (the Worker holds it). No
    // development sign-in: `signIn` below is the page's.
    const keys = generateKeypair();
    config.vars = {
      ...config.vars,
      AUTH_PUBLIC_KEY: hex(keys.publicKey),
      AUTH_SECRET_KEY: hex(keys.secretKey),
      AUTH_DEV: "0",
      // whom only this page signs in brings an application here: the one its server lends them
      AUTH_ARRIVALS: "1",
    };
    // One worker of this application per origin holds its pool: a reload waits for the previous
    // worker to let it go, another tab of the application is told so. Only a real worker (no
    // `scope` given) takes the lock, which ends with it.
    const wait = (options.attempts ?? 20) * 250;
    if (!options.scope && !(await holdPool(pool, wait)))
      throw new Error(
        `${options.name} is already open in another tab of this browser: use that tab, or close it and reload this one`,
      );
    const sqlite3 = await sqlite3InitModule();
    // The pool is exclusive per worker: a reload can find the previous worker still holding it.
    type Host = Awaited<ReturnType<typeof browserProjectRuntime>>;
    let host: Host | undefined;
    for (let attempt = 0; !host; attempt++) {
      try {
        host = await browserProjectRuntime({
          config,
          code: { bundle },
          sqlite3,
          pool,
          filesDir,
          // as on the other hosts, a model or a service on this machine is reached too
          network: PRIVATE_NETWORK,
          // A Worker a fragment loads runs in a Dedicated Worker of its own, so that one that never
          // yields can be ended and stops nobody else. The platform's own loaded code stays in this
          // realm, its facets' data in `pool` (statewalker/statewalker-platform#820).
          isolateScript: new URL("./cellb-isolate.js", base),
          isolates: (id: string) => !isPlatformCode(id),
        } as Parameters<typeof browserProjectRuntime>[0]);
      } catch (e) {
        if (attempt >= (options.attempts ?? 20)) throw e;
        await new Promise((r) => setTimeout(r, 250));
      }
    }
    const runtime = host.runtime;
    // The runtime of a supervised application is loaded code (core.host.workerd
    // `runtimeSupervisor`), and answers the page's connections with a `WebSocketPair`. CellB gives
    // the Workers' globals to the tab's own bundle; to code it loads in this realm it gives fetch's
    // classes only, and the rest is read from the realm.
    const realm = globalThis as {
      WebSocketPair?: unknown;
      __cellsGlobals?: Record<string, unknown>;
    };
    if (config.worker_loaders?.length) realm.WebSocketPair ??= realm.__cellsGlobals?.WebSocketPair;

    const relay = async (
      name: string,
      port: MessagePort,
      kind: "runtime" | "events" | "storage",
      token: string,
      id: number | undefined,
    ) => {
      const request = new Request(
        `http://browser${connectionPath(kind, name)}?token=${encodeURIComponent(token)}`,
      );
      // A browser drops `Upgrade` from every Request; CellB reads it from an own `headers`
      // (cellb's `withUpgrade`, src/ws/upgrade.ts).
      const headers = new Headers({ Upgrade: "websocket" });
      Object.defineProperty(request, "headers", { value: headers, configurable: true });
      const res = (await runtime.fetch(request)) as Response & { webSocket?: Socket };
      const ws = res.webSocket;
      if (!ws) return port.close();
      ws.accept();
      ws.addEventListener("message", (e) => port.postMessage(e.data));
      ws.addEventListener("close", () => {
        port.close();
        // the port's other end hears no close in every browser
        scope.postMessage({ closed: id });
      });
      port.onmessage = (e) => ws.send(e.data);
    };

    const object: MovingHost["object"] = (kind, name) =>
      (
        runtime.env[kind.toUpperCase()] as {
          getByName(n: string): ReturnType<MovingHost["object"]>;
        }
      ).getByName(name);

    // The page's application moved between this tab and a server, running (core.host moving.ts). What
    // it left half way when the tab closed is undone, or waits for its last step, before anything
    // here runs again.
    const leaves = departures(
      {
        fetch: async (request) => (await runtime.fetch(request)) as Response,
        moves: runtime.moves as unknown as MovingHost["moves"],
        object,
        read: imageReader(sqlite3),
      },
      moveLog(`${pool}-moves`),
    );
    await leaves.recover();
    const leave = departureRoutes(leaves);

    /** The page's token for `user`, whose runtimes this tab holds. It holds as long as any tab
     * lives (statewalker-platform#599): only this page asks for it and keeps it, in its memory. */
    const signIn = async (body: BodyInit | undefined) => {
      const { user } = await new Response(body).json();
      // all that is here is of whoever uses this browser, under whatever names they had
      const all = (await object("profile", PEOPLE).call("hostOwners", [])) as string[];
      const also = all.filter((name) => name !== user).map((name) => ({ name }));
      return isUserName(user)
        ? Response.json({ token: issueToken(hex(keys.secretKey), user, { ttl: TAB_TTL, also }) })
        : Response.json({ error: { code: "invalid", message: "local: user" } }, { status: 400 });
    };

    const answer = async (request: Request) =>
      (await leave(request.clone())) ?? ((await runtime.fetch(request)) as Response);

    scope.onmessage = async ({ data, ports }) => {
      const { id, path, method, body, headers, connect, kind, token } = data as {
        id?: number;
        path?: string;
        method?: string;
        body?: BodyInit;
        headers?: Record<string, string>;
        connect?: string;
        kind?: string;
        token?: string;
      };
      if (connect) {
        const port = ports[0];
        if (!port) return;
        return relay(
          String(connect),
          port,
          kind === "storage" || kind === "events" ? kind : "runtime",
          String(token ?? ""),
          id,
        );
      }
      let res: Response;
      try {
        res =
          method === "POST" && path === "/auth/local"
            ? await signIn(body)
            : await answer(new Request(`http://browser${path}`, { method, body, headers }));
      } catch (e) {
        // every request is answered: a failure is a 500, never a page left waiting, in the
        // platform's envelope `{ error: { code, message } }` (statewalker/statewalker-root#1006)
        res = Response.json(
          { error: { code: "internal", message: String((e as Error)?.message ?? e) } },
          { status: 500 },
        );
      }
      const bytes = await res.arrayBuffer();
      const replyHeaders: Record<string, string> = {};
      res.headers.forEach((value, key) => {
        replyHeaders[key] = value;
      });
      scope.postMessage(
        {
          id,
          status: res.status,
          type: res.headers.get("content-type"),
          headers: replyHeaders,
          body: bytes,
        },
        [bytes],
      );
    };
    await options.onStart?.({
      fetch: async (request) => (await runtime.fetch(request)) as Response,
      secret: hex(keys.secretKey),
    });
    scope.postMessage({ ready: true });
  } catch (e) {
    scope.postMessage({ failed: String((e as Error)?.stack ?? e) });
  }
}
