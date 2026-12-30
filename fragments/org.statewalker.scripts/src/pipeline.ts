// The scripts builder's pipeline (statewalker/statewalker-root#1143, point 8), one module for the
// whole project:
//
//   sources ─► scripts (one row per file with a default export) ─► bundle (one version)
//
// The bundle's task depends on the files esbuild read, or looked for, alone: a note edited beside
// the scripts builds nothing. A bundle that fails reports its problems and leaves the version in use.

import { type BuildTarget, PROBLEMS, type Problem, SOURCES } from "@statewalker/fragment.build/api";
import { hearing, readText, reportProblems } from "@statewalker/fragment.build/builder";
import type { BuilderDef } from "@statewalker/webrun-builder";
import type { FilesApi } from "@statewalker/webrun-files";
import { ID } from "./api.js";
import { clashes } from "./loaders.js";

const SCRIPTS = "scripts";
const VERSIONS = "versions";
const BUNDLE = "bundle";

const SOURCE = /\.[cm]?[jt]sx?$/;
const NONE = /\.d\.[cm]?ts$|\.(test|spec|config)\.[cm]?[jt]sx?$/;

/** Whether `path` may be a script: a source, neither declarations, a test nor a tool's options. */
export const maybeScript = (path: string): boolean => SOURCE.test(path) && !NONE.test(path);

/** Whether a module has a default export, comments aside. */
export const hasDefault = (text: string): boolean =>
  /(^|[;}\s])export\s+default\b|(^|[;}\s])export\s*\{[^}]*\bdefault\b[^}]*\}/.test(
    text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, ""),
  );

/** Bundles the scripts of `files` and puts the version in use: its problems, and its id when it is
 * good. */
export type BuildScripts = (
  files: FilesApi,
  scripts: string[],
) => Promise<{ version?: string; problems: Problem[] }>;

export function pipeline(target: BuildTarget, build: BuildScripts): BuilderDef[] {
  return [
    {
      id: SCRIPTS,
      inputs: [SOURCES],
      outputs: [SCRIPTS],
      async run(ctx) {
        if (!maybeScript(ctx.key)) return;
        await ctx.get(SOURCES, ctx.key);
        if (hasDefault((await readText(target.files, ctx.key)) ?? ""))
          ctx.emit(SCRIPTS, ctx.key, 1);
      },
    },
    {
      id: BUNDLE,
      kind: "reduce",
      inputs: [SCRIPTS],
      reads: [SOURCES],
      outputs: [VERSIONS, PROBLEMS],
      async run(ctx) {
        const scripts = (await ctx.list(SCRIPTS)).map((row) => row.key).sort();
        const heard = new Set<string>();
        try {
          const { version, problems } = await build(hearing(target.files, heard), scripts);
          const files = hearing(target.files, heard);
          const twice = await clashes(scripts, async (path) => files.exists(`/${path}`));
          reportProblems(ctx, BUNDLE, [
            ...problems,
            ...twice.map((c) => ({ builder: ID, severity: "warning" as const, ...c })),
          ]);
          if (version) ctx.emit(VERSIONS, "in-use", version);
        } finally {
          // what esbuild read, or looked for, is what this task depends on
          for (const p of heard) if (p && !p.startsWith("node_modules/")) await ctx.get(SOURCES, p);
        }
      },
    },
  ];
}
