// A module that a page's cells import (statewalker/statewalker-root#1159), made in the fragment's
// server part by webrun-modules' ESM transform (sucrase, then its imports rewritten in place).

import { detectFormat, newEsmTransform } from "@statewalker/webrun-modules";
import { ID, type Module } from "./api.js";
import { builtSpecifier, isLocal, modulePath } from "./names.js";
import { mappedModule } from "./source-map.js";

/** The module `path`, whose source is `source`, as a browser loads it; else why not. */
export async function moduleOf(path: string, source: string, cdn: string): Promise<Module> {
  const imports = new Set<string>();
  try {
    const format = detectFormat(path, source);
    const { code } = await newEsmTransform(true).transform(
      { path, source, format: format === "cjs" ? "esm" : format },
      (specifier) => {
        if (isLocal(specifier)) imports.add(specifier);
        return builtSpecifier(path, specifier, cdn);
      },
    );
    return { ...mappedModule(modulePath(path), path, source, code), imports: [...imports] };
  } catch (e) {
    const { message, loc } = e as { message?: string; loc?: { line?: number } };
    const said = String(message ?? e);
    const line = loc?.line ?? Number(/\((\d+):\d+\)/.exec(said)?.[1] ?? 0);
    return {
      imports: [],
      problem: {
        builder: ID,
        path,
        ...(line && { line }),
        severity: "error",
        message: said.replace(/\s*\(\d+:\d+\)\s*$/, ""),
      },
    };
  }
}
