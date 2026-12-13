// PROTOTYPE: CellB in the page's Dedicated Worker: the same Worker and Durable Objects as on
// workerd and Node (src/hosts/entry-browser.ts, bundled by scripts/build.ts with cellb's
// bundleWorkerForBrowser), cells in SQLite on OPFS (opfs-sahpool), files backends `sqlite`,
// `opfs` and `local`. The page sends `{ id, path, body }`; the reply is `{ id, body }` (the JSON
// the API answers).
//
// Source: @statewalker/cellb README, "A wrangler project in a browser worker". Simplified: one
// worker per tab (an origin's tabs would share shards: cellb's joinProjectShards).

import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { browserProjectRuntime } from "@statewalker/cellb/browser";

type Host = Awaited<ReturnType<typeof browserProjectRuntime>>;
const scope = self as unknown as {
  onmessage: (e: MessageEvent) => void;
  postMessage(message: unknown): void;
};

try {
  const [config, bundle] = await Promise.all([
    fetch(new URL("./wrangler.json", import.meta.url)).then((r) => r.json()),
    fetch(new URL("./worker.js", import.meta.url)).then((r) => r.text()),
  ]);
  const sqlite3 = await sqlite3InitModule();
  // The pool is exclusive per worker: a reload can find the previous worker still holding it.
  let host: Host | undefined;
  for (let attempt = 0; !host; attempt++) {
    try {
      host = await browserProjectRuntime({
        config,
        code: { bundle },
        sqlite3,
        pool: "platform-model",
        filesDir: "platform-model-files",
      } as Parameters<typeof browserProjectRuntime>[0]);
    } catch (e) {
      if (attempt > 20) throw e;
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  const runtime = host.runtime;
  scope.onmessage = async ({ data: { id, path, body } }) => {
    const res = await runtime.fetch(new Request(`http://browser${path}`, { method: "POST", body }));
    scope.postMessage({ id, body: await res.text() });
  };
  scope.postMessage({ ready: true });
} catch (e) {
  scope.postMessage({ failed: String((e as Error)?.stack ?? e) });
}
