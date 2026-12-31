// The build of the deployments' host-run test application, as an application of apps/ builds.

import { appBuilder } from "@statewalker/devkit.app.node";
import type { HostApp } from "@statewalker/devkit.app.node/hosts";
import { catalog } from "./catalog.ts";

export const root = new URL(".", import.meta.url).pathname;

export const { buildWorkerd, buildWeb, buildCloudflare } = appBuilder({
  root,
  catalog,
  fragmentFolder: (id) => new URL(`../../../${id}/src`, import.meta.url).pathname,
  vendor: [
    // SQLite for CellB in a tab, esbuild for the scripts it builds there
    { from: "@sqlite.org/sqlite-wasm", files: /^sqlite3\.wasm$/, to: "." },
    { from: "esbuild-wasm/package.json", files: /^esbuild\.wasm$/, to: "." },
  ],
});

/** The test application, as @statewalker/devkit.app.node/hosts runs it (run.ts). */
export const app: HostApp = {
  root,
  name: "deploy-on-hosts",
  catalog,
  buildWorkerd,
  buildWeb,
  buildCloudflare,
  publicOnly: true,
};
