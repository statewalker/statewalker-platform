// The browser host's worker URL: `cellb-host.js` beside the build, with what the page's address
// passes on to it. `?debug=1` turns the Worker's debug routes on. `?mesh=<file>.json` names the
// tab's mesh configuration, a file beside the build the worker reads to join an HTTPeers mesh
// (system.peers' `./browser`, statewalker/statewalker-platform#369): only a plain file name, so an
// address cannot point a tab's worker at another origin's configuration.

const MESH_FILE = /^[A-Za-z0-9._-]+\.json$/;

export function workerUrl(base: URL, params: URLSearchParams): URL {
  const url = new URL("./cellb-host.js", base);
  if (params.get("debug") === "1") url.searchParams.set("debug", "1");
  const mesh = params.get("mesh") ?? "";
  if (MESH_FILE.test(mesh) && !mesh.startsWith(".")) url.searchParams.set("mesh", mesh);
  // the page's own application, not one it only takes from its server: its files are those kept with
  // the page (core.host.browser offline.ts)
  if (params.get("host") === "browser") url.searchParams.set("host", "browser");
  return url;
}
