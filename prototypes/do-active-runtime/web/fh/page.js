// A tab of the browser fragment host: joins the shard pool and adds the three fragments.
import { joinFragmentShards } from "@statewalker/cellb/tabs";
const APP = "org.example.app";
async function fragment(dir, entry) {
  const [config, bundle] = await Promise.all([fetch(`/${dir}/wrangler.json`).then((r) => r.json()), fetch(`/${dir}/worker.js`).then((r) => r.text())]);
  return { config, code: { bundle }, entry };
}
window.ready = (async () => {
  const t0 = performance.now();
  const reg = await navigator.serviceWorker.register("/fh/sw.bundle.js", { scope: "/fh/", type: "module" });
  await navigator.serviceWorker.ready;
  const serviceWorker = async () => reg.active ?? (await navigator.serviceWorker.ready).active;
  const pool = await joinFragmentShards({
    shards: 1,
    basePath: "/fh/",
    spawn: () => new Worker("/fh/shard.bundle.js", { type: "module" }),
    serviceWorker,
  });
  const unsupported = {};
  unsupported[APP] = (await pool.add(APP, await fragment("app", "FRAGMENT"))).unsupported;
  unsupported["org.example.files"] = (await pool.add("org.example.files", await fragment("files", "INSTANCE"))).unsupported;
  unsupported["org.example.markdown"] = (await pool.add("org.example.markdown", await fragment("markdown", "INSTANCE"))).unsupported;
  window.pool = pool;
  return { loadMs: Math.round(performance.now() - t0), unsupported };
})();
window.api = async (path, init = {}) => {
  await window.ready;
  const res = await fetch(`/fh/fragments/${APP}${path}`, { method: init.method ?? "GET", body: init.body });
  const text = await res.text();
  try { return JSON.parse(text); } catch { return { error: `${res.status} ${text.slice(0, 300)}` }; }
};
