// PROTOTYPE: CellB in the page's Dedicated Worker: the same Worker and Durable Objects as on
// workerd and Node (src/entry-browser.js, bundled by run.mjs with cellb's bundleWorkerForBrowser),
// cells in SQLite on OPFS (opfs-sahpool), files backends `kv`, `opfs` and `local`. The page sends
// `{ id, path, body }`; the reply is `{ id, body }` (the JSON the API answers).
//
// Source: @statewalker/cellb README, "A wrangler project in a browser worker". Simplified: one
// worker per tab (an origin's tabs would share shards: cellb's joinProjectShards).
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { browserProjectRuntime } from "@statewalker/cellb/browser";

try {
  const [config, bundle] = await Promise.all([
    fetch(new URL("./wrangler.json", import.meta.url)).then((r) => r.json()),
    fetch(new URL("./worker.js", import.meta.url)).then((r) => r.text()),
  ]);
  const sqlite3 = await sqlite3InitModule();
  // The pool is exclusive per worker: a reload can find the previous worker still holding it.
  let host;
  for (let attempt = 0; !host; attempt++) {
    try {
      host = await browserProjectRuntime({
        config,
        code: { bundle },
        sqlite3,
        pool: "platform-model",
        filesDir: "platform-model-files",
      });
    } catch (e) {
      if (attempt > 20) throw e;
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  self.onmessage = async ({ data: { id, path, body } }) => {
    const res = await host.runtime.fetch(
      new Request(`http://browser${path}`, { method: "POST", body }),
    );
    self.postMessage({ id, body: await res.text() });
  };
  self.postMessage({ ready: true });
} catch (e) {
  self.postMessage({ failed: String(e?.stack ?? e) });
}
