// The CamelRun spike's test application's build, on @statewalker/devkit.app.node's builder,
// as an application of apps/ builds: web/build/ (the page) and workerd/ (the Worker). run.ts serves
// it.

import { appBuilder } from "@statewalker/devkit.app.node";
import type { HostApp } from "@statewalker/devkit.app.node/hosts";
import { catalog } from "./catalog.ts";

export const root = new URL(".", import.meta.url).pathname;

/** The folder holding a fragment's index.ts: `fragments/<id>/src` in the repository. */
const fragmentFolder = (id: string): string =>
  new URL(`../../../${id}/src`, import.meta.url).pathname;

export const { buildWorkerd, buildWeb, buildCloudflare } = appBuilder({
  root,
  catalog,
  fragmentFolder,
  // SQLite for CellB in a tab
  vendor: [{ from: "@sqlite.org/sqlite-wasm", files: /^sqlite3\.wasm$/, to: "." }],
});

/** The test application, as @statewalker/devkit.app.node/hosts serves it (run.ts). */
export const app: HostApp = {
  root,
  name: "camelrun-tests",
  catalog,
  buildWorkerd,
  buildWeb,
  buildCloudflare,
};
