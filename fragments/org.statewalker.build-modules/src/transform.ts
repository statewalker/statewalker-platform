// A module transformed, in the fragment's server part, by webrun-modules' ESM transform (sucrase,
// then its imports rewritten in place: a relative import of a `.ts` file points at its `.js`, a
// package at the CDN). It reads its source alone, and no file.

import type { Problem } from "@statewalker/fragment.build/api";
import { detectFormat, newEsmTransform } from "@statewalker/webrun-modules";
import { ID, type Transformed, type TransformOptions } from "./api.js";

/** A specifier as the built modules reach it. */
export function rewriter(cdn: string | false, versions: Record<string, string> = {}) {
  return (spec: string): string => {
    if (spec.startsWith("./") || spec.startsWith("../") || spec.startsWith("/"))
      return /\.(tsx?|mts|jsx|mjs)$/.test(spec)
        ? spec.replace(/\.(tsx?|mts|jsx|mjs)$/, ".js")
        : spec;
    if (/^[a-z][a-z0-9+.-]*:/i.test(spec) && !spec.startsWith("npm:")) return spec; // a URL, data:, node:
    if (cdn === false) return spec;
    const bare = spec.replace(/^npm:/, "");
    // `react-dom/client` is `react-dom@^19.0.0/client`
    const name = /^(@[^/]+\/)?[^/@]+(?=\/|$)/.exec(bare)?.[0];
    const version =
      name !== undefined && Object.hasOwn(versions, name) ? versions[name] : undefined;
    return `${cdn}${name && version ? `${name}@${version}${bare.slice(name.length)}` : bare}`;
  };
}

/** Where sucrase's or acorn's message says it stopped: "(3:7)" or ` line 3 col 7`. */
function problemOf(path: string, e: unknown): Problem {
  const err = e as { message?: string; loc?: { line?: number; column?: number } };
  const message = String(err?.message ?? e);
  const at = /\((\d+):(\d+)\)/.exec(message);
  const line = err?.loc?.line ?? (at ? Number(at[1]) : undefined);
  const column =
    err?.loc?.column !== undefined ? err.loc.column + 1 : at ? Number(at[2]) + 1 : undefined;
  return {
    builder: ID,
    path,
    ...(line ? { line } : {}),
    ...(line && column ? { column } : {}),
    severity: "error",
    message: message.replace(/\s*\(\d+:\d+\)\s*$/, ""),
  };
}

/** The module `path`, whose source is `source`, as an ES module a browser loads; else why not. */
export async function transformModule(
  path: string,
  source: string,
  { production, cdn, versions }: TransformOptions,
): Promise<Transformed> {
  try {
    const format = detectFormat(path, source);
    const { code } = await newEsmTransform(production).transform(
      { path, source, format: format === "cjs" ? "esm" : format },
      rewriter(cdn, versions),
    );
    return { code };
  } catch (e) {
    return { problem: problemOf(path, e) };
  }
}
