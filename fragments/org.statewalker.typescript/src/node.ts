// TypeScript's libraries on Node: the files of the `typescript-js` package this fragment depends
// on. A Node host's entry (and the fragment's tests) calls `useTypeScriptLibs(nodeLibs)`.

import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { LibLoader } from "./libs.js";

let folder: string | undefined;

/** Reads a library from `typescript-js/lib/`. */
export const nodeLibs: LibLoader = async (name) => {
  if (!/^lib\.[a-z0-9.]+\.d\.ts$/.test(name)) return undefined;
  folder ??= dirname(createRequire(import.meta.url).resolve("typescript-js/package.json"));
  try {
    return await readFile(join(folder, "lib", name), "utf8");
  } catch {
    return undefined;
  }
};
