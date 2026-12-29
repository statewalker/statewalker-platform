// CellB in a browser tab, without the application's page: the tab's Dedicated Worker runs the
// application's Worker (`src/hosts/entry-workerd.ts`, as CellB's browser bundle) through
// core.host.browser's `serveBrowserHost`, and the scenario calls it through the worker's request
// protocol, as the edge's fetch. For fixtures that have no page (no React, no Tailwind): the same
// Worker as on workerd and CellB on Node, its cells in the tab's OPFS. A restart reloads the tab:
// the worker ends, its objects with it, and their storage stays.

import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { dirname, extname, join } from "node:path";
import type { Port } from "@statewalker/core.host";
import {
  devLogin,
  type Fetcher,
  type HostApp,
  type HostRun,
  launchChromium,
  userOf,
  viaFetch,
} from "@statewalker/devkit.app.node/hosts";
import { rolldown } from "rolldown";

// biome-ignore lint/suspicious/noExplicitAny: the page's window
type Json = any;

const TYPES: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".json": "application/json",
  ".wasm": "application/wasm",
};

/** CellB's isolate worker, as one file beside the host worker `host`. */
async function buildIsolate(host: string, file: string) {
  const input = createRequire(host).resolve("@statewalker/cellb/isolate-worker");
  const build = await rolldown({ input, platform: "browser", logLevel: "warn" });
  await build.write({ file, format: "esm", codeSplitting: false });
  await build.close();
}

/** Builds `<root>tab/`: the Worker, its configuration, the host worker and a page that starts it. */
async function buildTab(root: string): Promise<string> {
  const out = join(root, "tab");
  mkdirSync(out, { recursive: true });
  const { bundleWorkerForBrowser } = await import("@statewalker/cellb/node");
  writeFileSync(
    join(out, "worker.js"),
    await bundleWorkerForBrowser(join(root, "src/hosts/entry-workerd.ts")),
  );
  const wrangler = JSON.parse(
    readFileSync(join(root, "wrangler.jsonc"), "utf8").replace(/^\s*\/\/.*$/gm, ""),
  );
  writeFileSync(join(out, "wrangler.json"), JSON.stringify({ ...wrangler, main: "worker.js" }));
  // the host worker (its imports resolve from this package's dependencies)
  const entry = join(out, "host.ts");
  writeFileSync(
    entry,
    `import { serveBrowserHost } from "@statewalker/core.host.browser/worker";\nawait serveBrowserHost({ name: "tab" });\n`,
  );
  const build = await rolldown({ input: entry, platform: "browser", logLevel: "warn" });
  await build.write({ file: join(out, "host.js"), format: "esm", codeSplitting: false });
  await build.close();
  const host = createRequire(import.meta.url).resolve("@statewalker/core.host.browser/worker");
  await buildIsolate(host, join(out, "cellb-isolate.js"));
  // SQLite's wasm, beside the host worker that loads it
  const sqlite = dirname(createRequire(host).resolve("@sqlite.org/sqlite-wasm"));
  cpSync(join(sqlite, "sqlite3.wasm"), join(out, "sqlite3.wasm"));
  writeFileSync(
    join(out, "index.html"),
    `<!doctype html><script type="module">
const worker = new Worker("./host.js?debug=1", { type: "module" });
const waiting = new Map();
let next = 0;
window.ready = new Promise((resolve, reject) => {
  worker.onmessage = ({ data }) => {
    if (data.ready) return resolve(true);
    if (data.failed) return reject(new Error(String(data.failed)));
    const done = waiting.get(data.id);
    waiting.delete(data.id);
    done?.(data);
  };
});
window.tabFetch = async (path, method, headers, body) => {
  const id = next++;
  const reply = new Promise((resolve) => waiting.set(id, resolve));
  worker.postMessage({ id, path, method, headers, body });
  const r = await reply;
  return { status: r.status, headers: r.headers, body: new TextDecoder().decode(r.body) };
};
const ports = [];
window.tabConnect = (connect, kind, token) => {
  const { port1, port2 } = new MessageChannel();
  const id = ports.push(port1) - 1;
  port1.onmessage = (e) => window.tabFrame(id, e.data);
  worker.postMessage({ connect, kind, token }, [port2]);
  return id;
};
window.tabSend = (id, data) => ports[id]?.postMessage(data);
</script>`,
  );
  return out;
}

/** Runs `scenario` on CellB in a tab (`run.host` is "browser"). */
export async function runOnWorkerTab(
  app: HostApp,
  scenario: (run: HostRun) => Promise<void>,
): Promise<void> {
  await app.buildWorkerd();
  const dir = await buildTab(app.root);
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    try {
      const body = readFileSync(join(dir, path === "/" ? "index.html" : path));
      res.writeHead(200, { "content-type": TYPES[extname(path) || ".html"] ?? "text/plain" });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  let browser: Awaited<ReturnType<typeof launchChromium>> | undefined;
  try {
    browser = await launchChromium();
    const page = await (await browser.newContext()).newPage();
    page.on("pageerror", (e) => console.log("tab error:", e.message));
    const open = async () => {
      await page.goto(`${origin}/`);
      await page.evaluate(() => (window as Json).ready);
    };
    // the tab's connections, bridged: frames out by evaluate, in by tabFrame
    const listeners = new Map<number, Set<(e: { data: unknown }) => void>>();
    await page.exposeFunction("tabFrame", (id: number, data: string) => {
      for (const l of listeners.get(id) ?? []) l({ data });
    });
    await open();
    const fetcher: Fetcher = async (request) => {
      const url = new URL(request.url);
      const headers: Record<string, string> = {};
      request.headers.forEach((v, k) => {
        headers[k] = v;
      });
      const body = request.method === "GET" ? undefined : await request.text();
      const r = await page.evaluate(
        ([path, method, headers, body]) => (window as Json).tabFetch(path, method, headers, body),
        [url.pathname + url.search, request.method, headers, body] as const,
      );
      return new Response(r.body, { status: r.status, headers: r.headers });
    };
    // a new worker has new keys (serveBrowserHost makes them): its tokens are new too
    let tokens = devLogin(fetcher, "/auth/local");
    const login = (user: string) => tokens(user);
    await scenario({
      host: "browser",
      api: viaFetch(fetcher, login),
      connect: async (name, kind = "runtime", as) => {
        const token = as ?? (await login(userOf(name)));
        const id = (await page.evaluate(([n, k, t]) => (window as Json).tabConnect(n, k, t), [
          name,
          kind,
          token,
        ] as const)) as number;
        listeners.set(id, new Set());
        let sent = Promise.resolve();
        return {
          // one after another, so frames keep their order
          postMessage: (data: unknown) => {
            sent = sent
              .then(() =>
                page.evaluate(([i, d]) => (window as Json).tabSend(i, d), [id, data] as const),
              )
              .then(
                () => {},
                (e) => console.log("tab frame not sent:", e),
              );
          },
          addEventListener: (_: string, l: (e: { data: unknown }) => void) =>
            listeners.get(id)?.add(l),
        } as unknown as Port;
      },
      mounts: [],
      restart: async () => {
        await open();
        tokens = devLogin(fetcher, "/auth/local");
      },
      edge: { fetch: fetcher, login },
    });
  } finally {
    await browser?.close();
    server.close();
  }
}
