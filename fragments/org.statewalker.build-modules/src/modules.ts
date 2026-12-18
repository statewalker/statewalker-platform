// The client modules' pipeline (statewalker/statewalker-root#859): one map builder over the
// sources, one task per file, each reading only its own file, so an edit transforms that file
// alone. A module (TS, TSX, JSX, JS) goes through webrun-modules' ESM transform (sucrase, then
// its imports rewritten in place: a relative import of a `.ts` file points at its `.js`, a
// package at the CDN); any other file is copied. A syntax error is the file's problem, and its
// last good output stays.

import { type BuildTarget, PROBLEMS, type Problem, SOURCES } from "@statewalker/fragment.build/api";
import { concat, reportProblems, writeBytes } from "@statewalker/fragment.build/builder";
import type { BuilderDef } from "@statewalker/webrun-builder";
import { detectFormat, newEsmTransform } from "@statewalker/webrun-modules";
import { DEFAULT_CDN, ID, MODULE_EXTENSIONS, type ModulesConfig } from "./api.js";

const DEF = "module";
const OUTPUTS = "modules";

const isModule = (path: string) =>
  !path.endsWith(".d.ts") && MODULE_EXTENSIONS.some((e) => path.endsWith(e));

/** A module's output path: its own, with `.js`. */
export const outputPath = (path: string) =>
  isModule(path) ? path.replace(/\.(tsx?|mts|jsx|mjs|js)$/, ".js") : path;

/** A specifier as the built modules reach it. */
export function rewriter(cdn: string | false) {
  return (spec: string): string => {
    if (spec.startsWith("./") || spec.startsWith("../") || spec.startsWith("/"))
      return /\.(tsx?|mts|jsx|mjs)$/.test(spec)
        ? spec.replace(/\.(tsx?|mts|jsx|mjs)$/, ".js")
        : spec;
    if (/^[a-z][a-z0-9+.-]*:/i.test(spec) && !spec.startsWith("npm:")) return spec; // a URL, data:, node:
    if (cdn === false) return spec;
    return `${cdn}${spec.replace(/^npm:/, "")}`;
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

export function pipeline(target: BuildTarget): BuilderDef[] {
  const config = target.config as ModulesConfig;
  const transform = newEsmTransform(config.production === true);
  const rewrite = rewriter(config.cdn === undefined ? DEFAULT_CDN : config.cdn);
  return [
    {
      id: DEF,
      inputs: [SOURCES],
      outputs: [OUTPUTS, PROBLEMS],
      async run(ctx) {
        const path = ctx.key;
        await ctx.get(SOURCES, path);
        const chunks: Uint8Array[] = [];
        for await (const c of target.files.read(`/${path}`)) chunks.push(c);
        const bytes = concat(chunks);
        const out = outputPath(path);
        if (!isModule(path)) {
          await writeBytes(target.output, out, bytes);
          ctx.emit(OUTPUTS, path, { out });
          return;
        }
        const source = new TextDecoder().decode(bytes);
        try {
          const format = detectFormat(path, source);
          const { code } = await transform.transform(
            { path, source, format: format === "cjs" ? "esm" : format },
            rewrite,
          );
          await writeBytes(target.output, out, code);
          ctx.emit(OUTPUTS, path, { out });
        } catch (e) {
          reportProblems(ctx, DEF, [problemOf(path, e)]);
        }
      },
      async dispose(key, outputs) {
        if (!outputs.some((o) => o.collection === OUTPUTS)) return;
        await target.output.remove(`/${outputPath(key)}`).catch(() => false);
      },
    },
  ];
}
