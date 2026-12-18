// The template's build: its folder, its catalog and its fragments' folders, on
// @statewalker/devkit.app-shell.node's builder (its conventions and bundles are described there).
//
// `node scripts/build.ts` builds workerd/ and web/build/; `buildCloudflare` the Cloudflare deployment
// (cloudflare/), which `node scripts/run.ts cloudflare` runs under `wrangler dev`.

import { appBuilder } from "@statewalker/devkit.app-shell.node";
import type { HostApp } from "@statewalker/devkit.app-shell.node/hosts";
import { catalog } from "../catalog.ts";

export const root = new URL("..", import.meta.url).pathname;

/** The folder holding a fragment's index.ts: its package in the repository's fragments/. */
const fragmentFolder = (id: string): string =>
  new URL(`../../../fragments/${id}/src`, import.meta.url).pathname;

export const { buildWorkerd, buildWeb, buildCloudflare } = appBuilder({
  root,
  catalog,
  fragmentFolder,
  // SQLite for CellB in a tab
  vendor: [{ from: "@sqlite.org/sqlite-wasm", files: /^sqlite3\.wasm$/, to: "." }],
});

/** The template, as @statewalker/devkit.app-shell.node/hosts runs it (scripts/run.ts). */
export const app: HostApp = {
  root,
  name: "template",
  catalog,
  buildWorkerd,
  buildWeb,
  buildCloudflare,
};

if (import.meta.url === `file://${process.argv[1]}`) {
  await buildWorkerd();
  await buildWeb();
  console.log("built: workerd/, web/build/");
}
