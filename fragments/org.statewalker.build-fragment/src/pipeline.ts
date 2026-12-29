// The fragment builder's pipeline (statewalker/statewalker-root#1102): the definition's facts, one
// task per half, and the archive.
//
//   sources ─► facts ─► runtime ─┐
//                    ├► server  ─┼─► archive (fragment.json, the modules it names)
//                    └► client  ─┘
//
// Each half's task depends on the files its bundle read, or looked for, alone: an edit of the
// client half builds that half again and no other. A half's module is written under its content's name
// before the archive is; the archive's task then writes `fragment.json`, which names one module per
// half, and removes the modules it named before. So the folder always holds one whole archive: when
// a half fails, `fragment.json` and the modules it names stay as they are.

import {
  type ArchiveHalf,
  type ArchiveManifest,
  archiveHalf,
  archiveManifest,
  checkCodeSize,
  type FragmentFacts,
  type FragmentPackage,
  HALF_NAMES,
  type HalfName,
  halfEntries,
} from "@statewalker/core.sdk/archive";
import { type BuildTarget, PROBLEMS, type Problem, SOURCES } from "@statewalker/fragment.build/api";
import { hearing, readText, reportProblems, writeBytes } from "@statewalker/fragment.build/builder";
import type { BuilderDef, Json, TaskContext } from "@statewalker/webrun-builder";
import { ARCHIVE, type BuildHalf, type FragmentBuildConfig, ID, type ReadFacts } from "./api.js";

/** One row, `fragment`: what the archive repeats of package.json and the definition. */
const FACTS = "facts";
const FRAGMENT = "fragment";
/** One row per half: the module built, or that it failed. */
const HALVES = "halves";
const ARCHIVES = "archives";

interface Facts {
  pkg: FragmentPackage;
  facts: FragmentFacts;
  entries: Partial<Record<HalfName, string>>;
}
type HalfRow = ArchiveHalf | { failed: true };

const PACKAGE = "package.json";
const INDEX = "src/index.ts";
const API = "src/api.ts";

const error = (path: string, message: string): Problem => ({
  builder: ID,
  path,
  severity: "error",
  message,
});

/** A file of the project, its row read too: the task runs again when it changes, or appears. */
async function source(ctx: TaskContext, target: BuildTarget, path: string) {
  await ctx.get(SOURCES, path);
  return readText(target.files, path);
}

function factsBuilder(target: BuildTarget, read: ReadFacts): BuilderDef {
  return {
    id: FACTS,
    kind: "reduce",
    inputs: [SOURCES],
    outputs: [FACTS, PROBLEMS],
    async run(ctx) {
      const json = await source(ctx, target, PACKAGE);
      const index = await source(ctx, target, INDEX);
      const missing = json === undefined ? PACKAGE : index === undefined ? INDEX : undefined;
      if (json === undefined || index === undefined) {
        reportProblems(ctx, FACTS, [
          error("", `Not a fragment's project: it has no ${missing} at its root`),
        ]);
        return;
      }
      let pkg: FragmentPackage;
      try {
        const { name, version, exports } = JSON.parse(json) as FragmentPackage;
        if (typeof name !== "string") throw new Error("it has no name");
        pkg = {
          name,
          ...(version ? { version } : {}),
          // the one entry the archive asks about
          ...(exports?.["./server"] ? { exports: { "./server": true } } : {}),
        };
      } catch (e) {
        reportProblems(ctx, FACTS, [error(PACKAGE, `Not a package: ${(e as Error).message}`)]);
        return;
      }
      const { facts, problems } = await read(index, await source(ctx, target, API));
      reportProblems(ctx, FACTS, problems);
      // a definition that can't be read yet: its halves are still built, for their problems
      ctx.emit(FACTS, FRAGMENT, {
        pkg,
        facts: facts ?? { id: "" },
        entries: halfEntries(pkg, facts ?? {}),
      } as unknown as Json);
    },
  };
}

function halfBuilder(target: BuildTarget, half: HalfName, build: BuildHalf): BuilderDef {
  return {
    id: half,
    kind: "reduce",
    inputs: [FACTS],
    reads: [SOURCES],
    outputs: [HALVES, PROBLEMS],
    async run(ctx) {
      const row = (await ctx.get(FACTS, FRAGMENT)) as unknown as Facts | undefined;
      const entry = row?.entries[half];
      if (!entry) return;
      const heard = new Set<string>();
      try {
        const { module, problems } = await build(
          hearing(target.files, heard),
          half,
          entry,
          target.config as FragmentBuildConfig,
        );
        reportProblems(ctx, half, problems);
        if (!module) {
          ctx.emit(HALVES, half, { failed: true });
          return;
        }
        const built = await archiveHalf(half, module);
        await writeBytes(target.output, `${ARCHIVE}/${built.file}`, module.code);
        ctx.emit(HALVES, half, built as unknown as Json);
      } finally {
        // what esbuild read, or looked for, is what this task depends on
        for (const p of heard) if (p && !p.startsWith("node_modules/")) await ctx.get(SOURCES, p);
      }
    },
  };
}

function archiveBuilder(target: BuildTarget): BuilderDef {
  return {
    id: ARCHIVES,
    kind: "reduce",
    inputs: [FACTS, HALVES],
    outputs: [ARCHIVES, PROBLEMS],
    async run(ctx) {
      const row = (await ctx.get(FACTS, FRAGMENT)) as unknown as Facts | undefined;
      const halves: Partial<Record<HalfName, ArchiveHalf>> = {};
      for (const name of HALF_NAMES) {
        const half = (await ctx.get(HALVES, name)) as unknown as HalfRow | undefined;
        if (half && !("failed" in half)) halves[name] = half;
      }
      // unread, or a half missing: the last good archive stays, and the problems say why
      if (!row?.facts.id || !halves.runtime) return;
      if (HALF_NAMES.some((name) => row.entries[name] && !halves[name])) return;
      const manifest = archiveManifest(row.pkg, row.facts, halves as ArchiveManifest["halves"]);
      const files: Record<string, string> = {};
      for (const { file } of Object.values(halves))
        files[file] = (await readText(target.output, `${ARCHIVE}/${file}`)) ?? "";
      try {
        checkCodeSize({ manifest, files });
      } catch (e) {
        reportProblems(ctx, ARCHIVES, [error("", (e as Error).message)]);
        return;
      }
      await writeBytes(
        target.output,
        `${ARCHIVE}/fragment.json`,
        `${JSON.stringify(manifest, null, 2)}\n`,
      );
      // the modules the archive no longer names, this one's failed attempts included
      for await (const { path, name } of target.output.list(`/${ARCHIVE}`))
        if (name !== "fragment.json" && !(name in files)) await target.output.remove(path);
      ctx.emit(ARCHIVES, FRAGMENT, manifest as unknown as Json);
    },
  };
}

/** The fragment builder's pipeline for one project; `build` bundles a half, `facts` reads the
 * definition. */
export function pipeline(
  target: BuildTarget,
  { half, facts }: { half: BuildHalf; facts: ReadFacts },
): BuilderDef[] {
  return [
    factsBuilder(target, facts),
    ...HALF_NAMES.map((name) => halfBuilder(target, name, half)),
    archiveBuilder(target),
  ];
}
