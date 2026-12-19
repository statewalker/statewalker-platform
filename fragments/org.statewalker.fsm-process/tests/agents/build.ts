// The agents test application's build, on @statewalker/devkit.app-shell.node's builder, as an
// application of apps/ builds: workerd/ (the Worker for workerd and for CellB on Node and Bun) and
// web/build/ (the page and the Worker CellB runs in the browser).

import { appBuilder } from "@statewalker/devkit.app-shell.node";
import type { HostApp } from "@statewalker/devkit.app-shell.node/hosts";
import { catalog } from "./catalog.ts";
import { ID as MODEL } from "./model.ts";

export const root = new URL(".", import.meta.url).pathname;

/** The folder holding a fragment's index.ts: the stand-in's is this folder, the others their
 * package's `fragments/<id>/src` in the repository. */
const fragmentFolder = (id: string): string =>
  id === MODEL ? root : new URL(`../../../${id}/src`, import.meta.url).pathname;

export const { buildWorkerd, buildWeb, buildCloudflare } = appBuilder({
  root,
  catalog,
  fragmentFolder,
  // SQLite for CellB in a tab
  vendor: [{ from: "@sqlite.org/sqlite-wasm", files: /^sqlite3\.wasm$/, to: "." }],
});

/** The test application, as @statewalker/devkit.app-shell.node/hosts runs it (run.ts). */
export const app: HostApp = {
  root,
  name: "fsm-process-agents",
  catalog,
  buildWorkerd,
  buildWeb,
  buildCloudflare,
};
