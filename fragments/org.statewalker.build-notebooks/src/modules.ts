// A module that a page's cells import (statewalker/statewalker-root#1159), made in the fragment's
// server part by webrun-modules' ESM transform (sucrase, then its imports rewritten in place).

import { detectFormat, newEsmTransform } from "@statewalker/webrun-modules";
import { type Cdn, ID, type Module } from "./api.js";
import { addressOf, builtSpecifier, isCarried, isLocal, modulePath } from "./names.js";
import { libraryOf } from "./packages.js";
import { mappedModule } from "./source-map.js";

/** The module `path`, whose source is `source`, as a browser loads it; else why not. */
export async function moduleOf(path: string, source: string, at: Cdn): Promise<Module> {
  const imports = new Set<string>();
  const urls = new Set<string>();
  try {
    const format = detectFormat(path, source);
    const { code } = await newEsmTransform(true).transform(
      { path, source, format: format === "cjs" ? "esm" : format },
      (specifier) => {
        const url = addressOf(specifier, at.cdn);
        if (isLocal(specifier)) imports.add(specifier);
        else if (url && isCarried(url, at)) urls.add(url);
        return builtSpecifier(path, specifier, at);
      },
    );
    return {
      ...mappedModule(modulePath(path), path, source, code),
      imports: [...imports],
      ...(at.origin && { needs: { urls: [...urls], library: libraryOf([], code) } }),
    };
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
