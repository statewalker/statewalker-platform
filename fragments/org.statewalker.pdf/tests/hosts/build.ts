// The host test application's build, on @statewalker/devkit.app.node's builder, as an application of
// apps/ builds: workerd/ (the Worker for workerd and for CellB on Node and Bun), web/build/ (the page
// and the Worker CellB runs in the browser) and cloudflare/ (one Worker per fragment with a server
// half). It ships Tesseract with English (shipped/, downloaded once by org.statewalker.ocr's script).

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { appBuilder } from "@statewalker/devkit.app.node";
import type { HostApp } from "@statewalker/devkit.app.node/hosts";
import { catalog } from "./app-catalog.ts";

export const root = new URL(".", import.meta.url).pathname;

if (!existsSync(`${root}shipped/org.statewalker.ocr/manifest.json`))
  execFileSync(
    process.execPath,
    [`${root}../../../org.statewalker.ocr/scripts/ship-ocr.ts`, root, "eng"],
    { stdio: "inherit" },
  );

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

/** The test application, as @statewalker/devkit.app.node/hosts runs it (run.ts). */
export const app: HostApp = {
  root,
  name: "scans-tests",
  catalog,
  buildWorkerd,
  buildWeb,
  buildCloudflare,
};
