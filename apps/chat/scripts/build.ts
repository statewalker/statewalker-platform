// The Chat application's build: its folder, its catalog and its fragments' folders, on
// @statewalker/devkit.app.node's builder (the conventions and the bundles are described there).
//
// `node scripts/build.ts` builds workerd/ and web/build/; `node scripts/build.ts cloudflare` the
// Cloudflare deployment in cloudflare/.

import { existsSync } from "node:fs";
import { appBuilder } from "@statewalker/devkit.app.node";
import type { HostApp } from "@statewalker/devkit.app.node/hosts";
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
    // PDFium's wasm, for the PDF fragment
    { from: "@embedpdf/pdfium", files: /^pdfium\.wasm$/, to: "vendor/embedpdf" },
    // SQLite for CellB in a tab
    { from: "@sqlite.org/sqlite-wasm", files: /^sqlite3\.wasm$/, to: "." },
  ],
});

/** This application, as @statewalker/devkit.app.node/hosts runs it. */
export const app: HostApp = {
  root,
  name: "chat",
  catalog,
  buildWorkerd,
  buildWeb,
  buildCloudflare,
  // the address of a site read as a website, `ps-<name>.localhost` on the loopback: PeerShare's
  // session shell, as its package builds it
  hosts: [
    {
      match: /^ps-[a-z0-9-]+\.localhost$/,
      root: new URL(
        "../../../fragments/org.statewalker.peershare/src/assets/shell",
        import.meta.url,
      ).pathname,
    },
  ],
};

if (import.meta.url === `file://${process.argv[1]}` && process.argv[2] === "cloudflare") {
  const { folders } = await buildCloudflare("chat");
  console.log(`built: ${folders.map((f) => f.slice(root.length)).join(", ")}`);
} else if (import.meta.url === `file://${process.argv[1]}`) {
  await buildWorkerd();
  await buildWeb();
  console.log("built: workerd/, web/build/");
}
