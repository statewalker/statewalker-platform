// PROTOTYPE: CellB in the page's Dedicated Worker: the same Worker and Durable Objects as on
// workerd and Node (src/hosts/entry-browser.ts, bundled by scripts/build.ts with cellb's
// bundleWorkerForBrowser), cells in SQLite on OPFS (opfs-sahpool), files backends `sqlite`,
// `opfs` and `local`. The page sends `{ id, path, method, body }`, a request to the edge
// (@statewalker/core.edge); the reply is `{ id, status, type, body }` (the response's bytes). Loaded
// with `?debug=1`, the Worker's DEBUG_API is "1": the debug routes answer. Its OPFS pool and files are
// the application's own (`template`): an app copied from this one renames them, or two apps on one
// origin share their objects.
//
// A connection: the page sends `{ connect: <runtime>, kind }` with a MessagePort; this worker
// opens the runtime's WebSocket (GET /ws/<runtime|events|storage>/<name>, the same routes as on
// workerd and CellB on Node) and relays its messages to and from that port. The page never sees
// the socket.
//
// Source: @statewalker/cellb README, "A wrangler project in a browser worker". Simplified: one
// worker per tab (an origin's tabs would share shards: cellb's joinProjectShards).

import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { browserProjectRuntime } from "@statewalker/cellb/browser";
import { hex } from "@statewalker/core.access";
import { generateKeypair } from "@statewalker/webrun-biscuit";

type Host = Awaited<ReturnType<typeof browserProjectRuntime>>;
interface Socket {
  accept(): void;
  send(data: string): void;
  addEventListener(type: string, listener: (e: { data: unknown }) => void): void;
}
const scope = self as unknown as {
  onmessage: (e: MessageEvent) => void;
  postMessage(message: unknown, transfer?: Transferable[]): void;
};

try {
  const [config, bundle] = await Promise.all([
    fetch(new URL("./wrangler.json", import.meta.url)).then((r) => r.json()),
    fetch(new URL("./worker.js", import.meta.url)).then((r) => r.text()),
  ]);
  if (new URL(import.meta.url).searchParams.get("debug") === "1")
    config.vars = { ...config.vars, DEBUG_API: "1" };
  // The gateway's key pair, made in this tab for its platform (Q2: the Worker holds it); the
  // development issuer signs the page in (Q1).
  const keys = generateKeypair();
  config.vars = {
    ...config.vars,
    AUTH_PUBLIC_KEY: hex(keys.publicKey),
    AUTH_SECRET_KEY: hex(keys.secretKey),
    AUTH_DEV: "1",
  };
  const sqlite3 = await sqlite3InitModule();
  // The pool is exclusive per worker: a reload can find the previous worker still holding it.
  let host: Host | undefined;
  for (let attempt = 0; !host; attempt++) {
    try {
      host = await browserProjectRuntime({
        config,
        code: { bundle },
        sqlite3,
        pool: "template",
        filesDir: "template-files",
      } as Parameters<typeof browserProjectRuntime>[0]);
    } catch (e) {
      if (attempt > 20) throw e;
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  const runtime = host.runtime;
  scope.onmessage = async ({
    data: { id, path, method, body, headers, connect, kind, token },
    ports,
  }) => {
    if (connect)
      return relay(
        String(connect),
        ports[0],
        kind === "storage" || kind === "events" ? kind : "runtime",
        token,
      );
    const res = await runtime.fetch(
      new Request(`http://browser${path}`, { method, body, headers }),
    );
    const bytes = await res.arrayBuffer();
    scope.postMessage(
      { id, status: res.status, type: res.headers.get("content-type"), body: bytes },
      [bytes],
    );
  };
  scope.postMessage({ ready: true });

  async function relay(
    name: string,
    port: MessagePort,
    kind: "runtime" | "events" | "storage",
    token: string,
  ) {
    const request = new Request(
      `http://browser/ws/${kind}/${encodeURIComponent(name)}?token=${encodeURIComponent(token)}`,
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
    ws.addEventListener("close", () => port.close());
    port.onmessage = (e) => ws.send(e.data);
  }
} catch (e) {
  scope.postMessage({ failed: String((e as Error)?.stack ?? e) });
}
