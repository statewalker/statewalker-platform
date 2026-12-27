// The measured application's build, as ../hosts/build.ts builds the one of the scanned documents.
// It ships Tesseract with English and French, and the model of the search by meaning, each
// downloaded once by its fragment's script.

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { appBuilder } from "@statewalker/devkit.app.node";
import type { HostApp } from "@statewalker/devkit.app.node/hosts";
import { catalog } from "./app-catalog.ts";

export const root = new URL(".", import.meta.url).pathname;
const fragments = `${root}../../..`;

const ship = (made: string, script: string, ...args: string[]) => {
  if (!existsSync(`${root}shipped/${made}/manifest.json`))
    execFileSync(process.execPath, [`${fragments}/${script}`, root, ...args], { stdio: "inherit" });
};
ship("org.statewalker.ocr", "org.statewalker.ocr/scripts/ship-ocr.ts", "eng", "fra");
ship("org.statewalker.search/model", "org.statewalker.search/scripts/ship-model.ts");

const { buildWorkerd, buildWeb, buildCloudflare } = appBuilder({
  root,
  catalog,
  fragmentFolder: (id) => `${fragments}/${id}/src`,
  // SQLite for CellB in a tab
  vendor: [{ from: "@sqlite.org/sqlite-wasm", files: /^sqlite3\.wasm$/, to: "." }],
});

export const app: HostApp = {
  root,
  name: "set-tests",
  catalog,
  buildWorkerd,
  buildWeb,
  buildCloudflare,
};
