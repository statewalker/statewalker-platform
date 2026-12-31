// The build of the SQL fragment's host-run test application, as an application of apps/ builds.

import { appBuilder } from "@statewalker/devkit.app.node";
import type { HostApp } from "@statewalker/devkit.app.node/hosts";
import { catalog } from "./catalog.ts";

export const root = new URL(".", import.meta.url).pathname;

export const { buildWorkerd, buildWeb, buildCloudflare } = appBuilder({
  root,
  catalog,
  fragmentFolder: (id) => new URL(`../../../${id}/src`, import.meta.url).pathname,
  vendor: [
    // SQLite for CellB in a tab, DuckDB for the SQL it answers there
    { from: "@sqlite.org/sqlite-wasm", files: /^sqlite3\.wasm$/, to: "." },
    { from: "@statewalker/fragment.sql-tables/engine/duckdb.wasm", files: /\.wasm$/, to: "duckdb" },
  ],
});

/** The test application, as @statewalker/devkit.app.node/hosts runs it (run.ts). */
export const app: HostApp = {
  root,
  name: "sql-on-hosts",
  catalog,
  buildWorkerd,
  buildWeb,
  buildCloudflare,
};
