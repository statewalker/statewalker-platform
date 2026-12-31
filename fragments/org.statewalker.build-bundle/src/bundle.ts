// The server bundle's pipeline (statewalker/statewalker-root#859): one map builder over the
// sources whose only working task is the entry's. The fragment's server part bundles it
// (src/bundling.ts), reading the project through a FilesApi that records every path esbuild asked
// for; each is then read from the engine's `sources` too, so those reads are the task's
// dependencies: editing a file the bundle imports builds it again, editing any other file does
// not, and a file it looked for and missed builds it again when it appears. A failed bundle
// reports esbuild's errors as problems and keeps the last good output.

import {
  type BuildTarget,
  insideProject,
  PROBLEMS,
  SOURCES,
} from "@statewalker/fragment.build/api";
import { hearing, readText, reportProblems } from "@statewalker/fragment.build/builder";
import type { BuilderDef } from "@statewalker/webrun-builder";
import { type Bundle, type BundleConfig, DEFAULT_ENTRIES, ID } from "./api.js";
import { bundleName, mainOf, parseWrangler, WRANGLER_FILES } from "./wrangler.js";

const DEF = "bundle";
const OUTPUTS = "bundles";

/** The entry the config names, else the Worker of `wrangler.json`, else the first default that the
 * sources hold. */
async function entryOf(
  config: BundleConfig,
  has: (path: string) => Promise<boolean>,
  read: (path: string) => Promise<string | undefined>,
) {
  if (config.entry) return config.entry;
  for (const file of WRANGLER_FILES) {
    if (!(await has(file))) continue;
    try {
      const main = mainOf(parseWrangler((await read(file)) ?? ""));
      if (main) return insideProject(main, "Worker (main)");
    } catch {
      // whoever runs the Worker says what is wrong with the file
    }
    break;
  }
  for (const e of DEFAULT_ENTRIES) if (await has(e)) return e;
  return undefined;
}

/** The server bundle's builder; `bundle`: what bundles the entry. */
export function pipeline(target: BuildTarget, bundle: Bundle): BuilderDef[] {
  const given = target.config as BundleConfig;
  // the manifest's paths stay inside the project (the entry) and the output folder (the bundle):
  // a build with one outside never starts, and says why
  const config: BundleConfig = {
    ...given,
    ...(given.entry !== undefined ? { entry: insideProject(given.entry, "bundle entry") } : {}),
    ...(given.out !== undefined ? { out: insideProject(given.out, "bundle output") } : {}),
  };
  const outOf = (entry: string) => String(config.out ?? bundleName(entry)).replace(/^\/+/, "");
  return [
    {
      id: DEF,
      inputs: [SOURCES],
      outputs: [OUTPUTS, PROBLEMS],
      async run(ctx) {
        // which source is the entry: a dependency of every task, so a new default entry counts
        const has = async (p: string) => (await ctx.get(SOURCES, p)) !== undefined;
        const entry = await entryOf(config, has, (p) => readText(target.files, p));
        if (ctx.key !== entry) {
          // the configured entry is missing: the project's problem, reported once (by the first
          // source's task: the manifest's own file is no source)
          if (!entry && ctx.key === (await ctx.list(SOURCES))[0]?.key)
            reportProblems(ctx, DEF, [
              {
                builder: ID,
                path: "",
                severity: "error",
                message: `No entry module: none of ${DEFAULT_ENTRIES.join(", ")}; name one in the manifest's builders ({ "id": "${ID}", "entry": "…" })`,
              },
            ]);
          return;
        }
        const heard = new Set<string>();
        const out = outOf(entry);
        try {
          const { size, problems } = await bundle(
            hearing(target.files, heard),
            target.output,
            entry,
            out,
            config,
          );
          reportProblems(ctx, DEF, problems);
          if (size !== undefined) ctx.emit(OUTPUTS, entry, { out, size });
        } finally {
          // what esbuild read (or looked for) is what this task depends on
          for (const p of heard) if (p && !p.startsWith("node_modules/")) await ctx.get(SOURCES, p);
        }
      },
      async dispose(key, outputs) {
        // the entry is gone: so is its bundle
        if (!outputs.some((o) => o.collection === OUTPUTS)) return;
        const out = outOf(key);
        await target.output.remove(`/${out}`).catch(() => false);
        await target.output.remove(`/${out}.map`).catch(() => false);
      },
    },
  ];
}
