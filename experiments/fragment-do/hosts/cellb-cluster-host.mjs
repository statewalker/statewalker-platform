// PROTOTYPE (statewalker/statewalker-root#974): a browser tab as a NODE of a workerd cluster.
// CellB in this Dedicated Worker runs the supervisor Worker (worker.js, wrangler.json) with its
// cells in the cluster's S3 bucket (RustFS, through the page server's /s3 proxy, signed as the real
// endpoint) and reaches the other nodes through the page server's relay (/cluster,
// attachClusterBridge). The platform's serveBrowserHost takes no bucket, so this is its small twin.
//
// Messages: { start: { node, nodeId, s3, key, vars } } -> { ready } | { failed };
//           { id, path, method, body } -> { id, status, text }; { stop } -> { stopped }.
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { browserProjectRuntime } from "@statewalker/cellb/browser";

let runtime;
let closeHost;
self.onmessage = async ({ data }) => {
  if (data.start) {
    try {
      const { node, nodeId, s3, key, vars } = data.start;
      const base = new URL("./", self.location.href);
      const [config, bundle] = await Promise.all([
        fetch(new URL("./wrangler.json", base)).then((r) => r.json()),
        fetch(new URL("./worker.js", base)).then((r) => r.text()),
      ]);
      config.vars = { ...config.vars, ...vars, NODE_ID: nodeId };
      const sqlite3 = await sqlite3InitModule();
      const host = await browserProjectRuntime({
        config,
        code: { bundle },
        sqlite3,
        pool: `cluster-${nodeId}`,
        filesDir: `cluster-${nodeId}-files`,
        bucket: {
          s3: { ...s3, endpoint: new URL("/s3", self.location.origin).href },
          node,
          format: "workerd",
          cluster: {
            key,
            bridge: new URL("/cluster", self.location.origin).href.replace(/^http/, "ws"),
          },
        },
      });
      runtime = host.runtime;
      closeHost = () => host.close();
      self.postMessage({ ready: true });
    } catch (e) {
      self.postMessage({ failed: String(e?.stack ?? e) });
    }
    return;
  }
  if (data.stop) {
    await closeHost?.().catch(() => {});
    runtime = undefined;
    return self.postMessage({ stopped: true });
  }
  const { id, path, method, body } = data;
  let status = 500;
  let text;
  try {
    const res = await runtime.fetch(new Request(`http://browser${path}`, { method, body }));
    status = res.status;
    text = await res.text();
  } catch (e) {
    text = JSON.stringify({ error: String(e?.message ?? e) });
  }
  self.postMessage({ id, status, text });
};
