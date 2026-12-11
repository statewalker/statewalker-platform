// CellB in the browser: a Dedicated Worker that loads the built app project (cellb build) with its
// cells in SQLite on OPFS, and turns hibernation on itself (loadProject takes no hibernateAfterMs in
// 0.24.2): it sweeps runtime.hibernateIdle(HIBERNATE_MS).
import { loadProject } from "@statewalker/cellb/browser";

const HIBERNATE_MS = 1000;
let project;
let slept = 0;
const ready = (async () => {
  const t0 = performance.now();
  project = await loadProject(new URL("/app/", self.location.origin).href, {
    data: "do-active-runtime",
    isolateScript: new URL("/isolate-worker.js", self.location.origin),
  });
  setInterval(() => (slept += project.runtime.hibernateIdle(HIBERNATE_MS)), HIBERNATE_MS / 2);
  return { loadMs: Math.round(performance.now() - t0), unsupported: project.unsupported };
})();
self.onmessage = async ({ data: { id, path, method, body } }) => {
  try {
    const info = await ready;
    if (path === "/__host") return self.postMessage({ id, status: 200, text: JSON.stringify({ ...info, slept }) });
    const res = await project.fetch(new Request(`http://local${path}`, { method: method ?? "GET", body: method && method !== "GET" ? body : undefined }));
    self.postMessage({ id, status: res.status, text: await res.text() });
  } catch (e) {
    self.postMessage({ id, status: 599, text: JSON.stringify({ error: String(e?.stack ?? e) }) });
  }
};
