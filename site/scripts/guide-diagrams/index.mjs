// Writes every diagram of the fragment guide (docs/guide/) into docs/diagrams/guide/: runs each
// script of this folder, in name order. Plain Node: `node site/scripts/guide-diagrams/index.mjs`.
// A page writer adds `<NN>-<topic>.mjs` here (docs/guide/WRITING.md); index.mjs and out.mjs are
// not diagram scripts.

import { readdirSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const skip = new Set(["index.mjs", "out.mjs"]);
const scripts = readdirSync(here)
  .filter((f) => f.endsWith(".mjs") && !skip.has(f))
  .sort();
for (const f of scripts) await import(pathToFileURL(`${here}/${f}`).href);
const { OUT } = await import("./out.mjs");
console.log(`${scripts.length} diagram scripts (${scripts.join(", ")}) written to ${OUT}`);
