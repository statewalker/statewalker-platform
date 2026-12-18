// The wiki's host test application's build, on @statewalker/devkit.app-shell.node's builder, as an
// application of apps/ builds: workerd/ (the Worker for workerd and for CellB on Node and Bun),
// web/build/ (the page and the Worker CellB runs in the browser) and cloudflare/ (one Worker per
// fragment with a server half). run.ts runs it on a host.

import { appBuilder } from "@statewalker/devkit.app-shell.node";
import type { HostApp } from "@statewalker/devkit.app-shell.node/hosts";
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

/** The test application, as @statewalker/devkit.app-shell.node/hosts runs it (run.ts). */
export const app: HostApp = {
  root,
  name: "wiki-tests",
  catalog,
  buildWorkerd,
  buildWeb,
  buildCloudflare,
};
