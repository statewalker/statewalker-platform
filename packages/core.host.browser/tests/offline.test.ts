// The ServiceWorker that keeps a page with its build (src/offline.ts), over a cache and a web
// server of the test's own.

import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { type KeeperScope, type KeptBuild, keepPage, TAKE_OVER } from "../src/offline.js";

const PAGE = "https://notes.test/";
const hash = (text: string) => createHash("sha256").update(text).digest("base64");
const buildOf = (version: string, files: Record<string, string>): KeptBuild => ({
  version,
  files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, hash(v)])),
});

function browser() {
  const stores = new Map<string, Map<string, Response>>();
  const served: Record<string, string> = {};
  const asked: string[] = [];
  const pages = [{ id: "tab", url: `${PAGE}?host=browser` }];
  let online = true;
  const open = async (name: string) => {
    const store = stores.get(name) ?? new Map<string, Response>();
    stores.set(name, store);
    return {
      match: async (url: string) => store.get(url)?.clone(),
      put: async (url: string, res: Response) => void store.set(url, res),
    };
  };
  const caches = {
    open,
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
    match: async (url: string) => {
      return [...stores.values()]
        .find((s) => s.has(url))
        ?.get(url)
        ?.clone();
    },
  } as unknown as CacheStorage;
  /** Starts the worker of `build`: how it is sent events. */
  const worker = (build: KeptBuild) => {
    const listeners = new Map<string, (event: object) => void>();
    let skipped = false;
    keepPage(
      {
        location: { href: `${PAGE}build/offline.js` },
        registration: { scope: PAGE },
        caches,
        clients: {
          get: async (id) => pages.find((p) => p.id === id),
          matchAll: async () => pages,
          claim: async () => {},
        },
        skipWaiting: async () => {
          skipped = true;
        },
        fetch: async (request, init) => {
          const url = typeof request === "string" ? request : request.url;
          asked.push(url);
          if (!online) throw new TypeError("Failed to fetch");
          const { origin, pathname } = new URL(url);
          const text = served[origin + pathname];
          if (text === undefined) return new Response("", { status: 404 });
          if (init?.integrity && init.integrity !== `sha256-${hash(text)}`)
            throw new TypeError("integrity");
          return new Response(text);
        },
        addEventListener: (type, listener) =>
          listeners.set(type, listener as (event: object) => void),
      } satisfies KeeperScope,
      build,
    );
    const send = async (type: string, event: object = {}) => {
      let work: Promise<unknown> | undefined;
      const waitUntil = (p: Promise<unknown>) => {
        work = p;
      };
      listeners.get(type)?.({ ...event, waitUntil, respondWith: waitUntil });
      return work;
    };
    const get = async (url: string, clientId = "tab", mode = "cors") => {
      const request = { url, mode, method: "GET", headers: new Headers() };
      const res = (await send("fetch", { request, clientId })) as Response | undefined;
      return res?.text();
    };
    return { send, get, open: (url: string) => get(url, "", "navigate"), skipped: () => skipped };
  };
  const serve = (index: string, files: Record<string, string>) => {
    for (const key of Object.keys(served)) delete served[key];
    served[PAGE] = index;
    for (const [k, v] of Object.entries(files)) served[`${PAGE}build/${k}`] = v;
  };
  return { worker, serve, asked, pages, stores, offline: () => (online = false) };
}

const ONE = { "app.js": "one", "chunks/react-abcd1234.js": "react", "shipped/s/model": "big" };

it("a page of the tab, and its build, come from here without a network", async () => {
  const at = browser();
  at.serve("<page one>", ONE);
  const w = at.worker(buildOf("1", ONE));
  await w.send("install");
  await w.send("activate");
  expect(at.asked).not.toContain(`${PAGE}build/shipped/s/model`);
  expect(await w.get(`${PAGE}build/shipped/s/model`)).toBe("big"); // kept once it is used
  at.offline();
  expect(await w.open(`${PAGE}?host=browser&runtime=a%2Fnotes`)).toBe("<page one>");
  expect(await w.open(`${PAGE}?runtime=a%2Fnotes`)).toBe("<page one>");
  expect(await w.get(`${PAGE}build/app.js?debug=0`)).toBe("one");
  expect(await w.get(`${PAGE}build/shipped/s/model`)).toBe("big");
  // never the host's own answers
  expect(await w.get(`${PAGE}moves/a/b/state`)).toBeUndefined();
  expect(await w.open(`${PAGE}moves/`)).toBeUndefined();
});

it("a page whose application is on the server gets the server's version", async () => {
  const at = browser();
  at.serve("<page one>", ONE);
  const w = at.worker(buildOf("1", ONE));
  await w.send("install");
  at.serve("<page two>", { ...ONE, "app.js": "two" });
  at.pages.push({ id: "there", url: PAGE });
  expect(await w.open(PAGE)).toBe("<page two>");
  expect(await w.get(`${PAGE}build/app.js`, "there")).toBe("two");
  // and the tab's page all of its own
  expect(await w.open(`${PAGE}?host=browser`)).toBe("<page one>");
  expect(await w.get(`${PAGE}build/app.js`)).toBe("one");
});

it("a new version waits beside the old one while another page is open", async () => {
  const at = browser();
  at.serve("<page one>", ONE);
  await at.worker(buildOf("1", ONE)).send("install");
  const two = { ...ONE, "app.js": "two" };
  at.serve("<page two>", two);
  at.asked.length = 0;
  const next = at.worker(buildOf("2", two));
  await next.send("install");
  expect(at.asked).toEqual([`${PAGE}build/app.js`, `${PAGE}?host=browser`]); // what has not changed is copied
  expect(at.stores.size).toBe(2);
  at.pages.push({ id: "other", url: `${PAGE}?host=browser` });
  await next.send("message", { data: TAKE_OVER });
  expect(next.skipped()).toBe(false);
  at.pages.pop();
  await next.send("message", { data: TAKE_OVER });
  expect(next.skipped()).toBe(true);
  await next.send("activate");
  expect(at.stores.size).toBe(1);
  expect(await next.get(`${PAGE}build/app.js`)).toBe("two");
});

it("files of two versions are not kept together", async () => {
  const at = browser();
  at.serve("<page two>", { ...ONE, "app.js": "two" });
  await expect(at.worker(buildOf("1", ONE)).send("install")).rejects.toThrow("integrity");
});
