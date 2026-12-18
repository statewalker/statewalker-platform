// The server bundle's pipeline (statewalker/statewalker-root#859): one map builder over the
// sources whose only working task is the entry's. It bundles the entry with webrun-bundler on
// esbuild-wasm, reading the project through a FilesApi that records every path esbuild asked
// for; each is then read from the engine's `sources` too, so those reads are the task's
// dependencies: editing a file the bundle imports builds it again, editing any other file does
// not, and a file it looked for and missed builds it again when it appears. A failed bundle
// reports esbuild's errors as problems and keeps the last good output.

import {
  type BuildTarget,
  insideProject,
  PROBLEMS,
  type Problem,
  SOURCES,
} from "@statewalker/fragment.build/api";
import { reportProblems, writeBytes } from "@statewalker/fragment.build/builder";
import type { BuilderDef } from "@statewalker/webrun-builder";
import {
  bundle,
  chainPackages,
  nodeModulesPackages,
  npmPackages,
} from "@statewalker/webrun-bundler";
import type { FilesApi } from "@statewalker/webrun-files";
import { type BundleConfig, DEFAULT_ENTRIES, ID } from "./api.js";
import { esbuild } from "./esbuild.js";

const DEF = "bundle";
const OUTPUTS = "bundles";

/** esbuild's file ids (`webrun:~/src/a.ts`, `~/src/a.ts`): the project's `src/a.ts`. */
const projectPath = (file: string | undefined) => {
  const id = (file ?? "").replace(/^webrun:/, "");
  return id.startsWith("~/") ? id.slice(2) : id;
};

/** The project's files as esbuild reads them, every path asked for heard (read or not). */
function reading(files: FilesApi, heard: Set<string>): FilesApi {
  const reads = new Set(["read", "stats", "exists", "list"]);
  return new Proxy(files, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") return value;
      if (reads.has(String(prop)))
        return (path: string, ...rest: unknown[]) => {
          heard.add(String(path).replace(/^\/+/, ""));
          return value.call(target, path, ...rest);
        };
      return value.bind(target);
    },
  });
}

interface EsbuildMessage {
  text: string;
  location?: { file?: string; line?: number; column?: number } | null;
}

const problemOf = (m: EsbuildMessage, severity: Problem["severity"]): Problem => ({
  builder: ID,
  path: projectPath(m.location?.file),
  ...(m.location?.line ? { line: m.location.line } : {}),
  ...(m.location?.line ? { column: (m.location.column ?? 0) + 1 } : {}),
  severity,
  message: m.text,
});

/** The entry the config names, else the first default that the sources hold. */
async function entryOf(config: BundleConfig, has: (path: string) => Promise<boolean>) {
  if (config.entry) return config.entry;
  for (const e of DEFAULT_ENTRIES) if (await has(e)) return e;
  return undefined;
}

export function pipeline(target: BuildTarget): BuilderDef[] {
  const given = target.config as BundleConfig;
  // the manifest's paths stay inside the project (the entry) and the output folder (the bundle):
  // a build with one outside never starts, and says why
  const config: BundleConfig = {
    ...given,
    ...(given.entry !== undefined ? { entry: insideProject(given.entry, "bundle entry") } : {}),
    ...(given.out !== undefined ? { out: insideProject(given.out, "bundle output") } : {}),
  };
  const outOf = (entry: string) =>
    String(
      config.out ??
        `${entry
          .split("/")
          .pop()
          ?.replace(/\.[cm]?[jt]sx?$/, "")}.js`,
    ).replace(/^\/+/, "");
  return [
    {
      id: DEF,
      inputs: [SOURCES],
      outputs: [OUTPUTS, PROBLEMS],
      async run(ctx) {
        // which source is the entry: a dependency of every task, so a new default entry counts
        const has = async (p: string) => (await ctx.get(SOURCES, p)) !== undefined;
        const entry = await entryOf(config, has);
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
          const result = await bundle({
            esbuild: await esbuild(),
            files: reading(target.files, heard),
            root: "/",
            entry: `/${entry}`,
            outfile: out.split("/").pop() ?? out,
            packages: config.npm
              ? chainPackages(nodeModulesPackages(), npmPackages())
              : nodeModulesPackages(),
            external: config.external ?? ["cloudflare:*", "node:*"],
            conditions: config.conditions ?? ["workerd", "worker", "browser"],
            platform: config.platform ?? "neutral",
            ...(config.minify ? { minify: true } : {}),
          });
          await writeBytes(target.output, out, result.code);
          await writeBytes(target.output, `${out}.map`, JSON.stringify(result.map));
          reportProblems(
            ctx,
            DEF,
            (result.warnings as EsbuildMessage[]).map((w) => problemOf(w, "warning")),
          );
          ctx.emit(OUTPUTS, entry, { out, size: result.code.length });
        } catch (e) {
          const errors = (e as { errors?: EsbuildMessage[] }).errors;
          reportProblems(
            ctx,
            DEF,
            errors?.length
              ? errors.map((m) => problemOf(m, "error"))
              : [
                  {
                    builder: ID,
                    path: entry,
                    severity: "error",
                    message: String((e as Error)?.message ?? e),
                  },
                ],
          );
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
