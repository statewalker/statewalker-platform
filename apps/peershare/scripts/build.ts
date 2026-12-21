// The PeerShare application's build: its folder, its catalog and its fragments' folders, on
// @statewalker/devkit.app-shell.node's builder (the conventions and the bundles are described there).
//
// `node scripts/build.ts` builds workerd/ and web/build/; `node scripts/build.ts cloudflare` the
// Cloudflare deployment in cloudflare/.

import { existsSync } from "node:fs";
import { appBuilder } from "@statewalker/devkit.app-shell.node";
import type { HostApp } from "@statewalker/devkit.app-shell.node/hosts";
import { catalog } from "../catalog.ts";

export const root = new URL("..", import.meta.url).pathname;

/** The folder holding a fragment's index.ts: its package's `fragments/<id>/src` in the repository;
 * for a fragment's default translation sidecar (`<host>.l10n`), its host package's `./l10n` entry,
 * `fragments/<host>/src/l10n` (statewalker/statewalker-root#951). */
export const fragmentFolder = (id: string): string => {
  const own = new URL(`../../../fragments/${id}/src`, import.meta.url).pathname;
  const host = /^(.+)\.l10n$/.exec(id)?.[1];
  return host && !existsSync(own)
    ? new URL(`../../../fragments/${host}/src/l10n`, import.meta.url).pathname
    : own;
};

export const { buildWorkerd, buildWeb, buildCloudflare, catalogFragments } = appBuilder({
  root,
  catalog,
  fragmentFolder,
  vendor: [
    // SQLite for CellB in a tab
    { from: "@sqlite.org/sqlite-wasm", files: /^sqlite3\.wasm$/, to: "." },
  ],
});

/** This application, as @statewalker/devkit.app-shell.node/hosts runs it. */
export const app: HostApp = {
  root,
  name: "peershare",
  catalog,
  buildWorkerd,
  buildWeb,
  buildCloudflare,
  // its session origins on the loopback, `ps-<name>.localhost`: the fragment's session shell, from
  // the build (statewalker/statewalker-platform#326)
  hosts: [
    {
      match: /^ps-[a-z2-7]+\.localhost$/,
      root: `${root}web/build/fragments/org.statewalker.peershare/assets/shell`,
    },
  ],
};

if (import.meta.url === `file://${process.argv[1]}` && process.argv[2] === "cloudflare") {
  const { folders } = await buildCloudflare("peershare");
  console.log(`built: ${folders.map((f) => f.slice(root.length)).join(", ")}`);
} else if (import.meta.url === `file://${process.argv[1]}`) {
  await buildWorkerd();
  await buildWeb();
  console.log("built: workerd/, web/build/");
}
