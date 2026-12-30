// The fragment builder's pipeline (statewalker/statewalker-root#1102): the definition's facts, one
// task per half, and the archive.
//
//   sources ─► facts ─► runtime ─► declared ─┐
//                    ├► server  ──────────────┼─► archive (fragment.json, the files it lists)
//                    └► client  ─► styles ────┘
//
// Each half's task depends on the files its bundle read, or looked for, alone: an edit of the
// client half builds that half and its styles again, and no other. `declared` is what only running
// the definition says (src/definition.ts). Each part is kept, as it is built, in the project's
// repository of builds (`Store`), and its row has its name there; the archive's task commits them as
// one build once every part is there. So when a part fails, the last good build stays the newest.

import {
  archiveFile,
  archiveFiles,
  archiveOf,
  type BuiltModule,
  checkCodeSize,
  type FileRole,
  type FragmentFacts,
  type FragmentManifest,
  type FragmentPackage,
  fragmentManifest,
  HALF_NAMES,
  type HalfName,
  halfEntries,
  type ManifestFile,
  manifestText,
  ownStyles,
  unversionedDependencies,
} from "@statewalker/core.sdk/archive";
import { type BuildTarget, PROBLEMS, type Problem, SOURCES } from "@statewalker/fragment.build/api";
import { hearing, readText, reportProblems } from "@statewalker/fragment.build/builder";
import type { BuilderDef, Json, TaskContext } from "@statewalker/webrun-builder";
import {
  type BuildHalf,
  type BuildStyles,
  type BuiltHalf,
  type FragmentBuildConfig,
  ID,
  type ReadFacts,
  type RunDefinition,
  type Store,
} from "./api.js";

/** One row, `fragment`: what the archive repeats of package.json and the definition. */
const FACTS = "facts";
const FRAGMENT = "fragment";
/** One row per half: the file built, or that it failed. */
const HALVES = "halves";
/** One row, `styles`, as a half's. */
const STYLES = "styles";
/** One row, `fragment`: what running the definition says, or that it failed. */
const DECLARED = "declared";
const ARCHIVES = "archives";

interface Facts {
  pkg: FragmentPackage;
  facts: FragmentFacts;
  entries: Partial<Record<HalfName, string>>;
  /** The versions package.json leaves to the workspace or to a catalog: as installed, else as
   * this platform has them. */
  versions: Record<string, string>;
}
type Failed = { failed: true };
/** `stored`: its name in the repository of builds. */
type FileRow = (ManifestFile & { stored: string }) | Failed;
type DeclaredRow = { facts?: FragmentFacts } | Failed;
const FAILED: Failed = { failed: true };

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
        pkg = JSON.parse(json) as FragmentPackage;
        if (typeof pkg?.name !== "string") throw new Error("it has no name");
      } catch (e) {
        reportProblems(ctx, FACTS, [error(PACKAGE, `Not a package: ${(e as Error).message}`)]);
        return;
      }
      const {
        facts,
        problems,
        versions: provided = {},
      } = await read(index, await source(ctx, target, API));
      reportProblems(ctx, FACTS, problems);
      const versions: Record<string, string> = {};
      for (const name of unversionedDependencies(pkg)) {
        const installed = await readText(target.files, `node_modules/${name}/package.json`);
        const version = installed ? JSON.parse(installed).version : provided[name];
        if (version) versions[name] = version;
      }
      // a definition that can't be read yet: its halves are still built, for their problems
      ctx.emit(FACTS, FRAGMENT, {
        pkg,
        facts: facts ?? { id: "" },
        entries: halfEntries(pkg, facts ?? {}),
        versions,
      } as unknown as Json);
    },
  };
}

function halfBuilder(
  target: BuildTarget,
  store: Store,
  half: HalfName,
  build: BuildHalf,
): BuilderDef {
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
        const built = await build(
          hearing(target.files, heard),
          half,
          entry,
          target.config as FragmentBuildConfig,
        );
        ctx.emit(HALVES, half, await partOf(ctx, store, half, built));
      } finally {
        await dependOn(ctx, heard);
      }
    },
  };
}

/** What a compiler read of the project, or looked for, is what its task depends on. */
async function dependOn(ctx: TaskContext, heard: Set<string>) {
  for (const p of heard) if (p && !p.startsWith("node_modules/")) await ctx.get(SOURCES, p);
}

/** Keeps what was built for `role` and reports its problems; its row. */
async function partOf(
  ctx: TaskContext,
  store: Store,
  role: FileRole,
  { module, problems }: BuiltHalf,
): Promise<Json> {
  reportProblems(ctx, role, problems);
  if (!module) return { ...FAILED };
  const stored = await store.write(module.code);
  return { ...(await archiveFile(role, module)), stored } as unknown as Json;
}

async function kept(store: Store, { file, stored }: { file: string; stored: string }) {
  const code = await store.read(stored);
  if (code === undefined)
    throw new Error(`The repository of builds lost ${file}: clean the project, and build it again`);
  return code;
}

/** A half that was built: its code and what its row says of it; none of one that failed. */
async function builtHalf(ctx: TaskContext, store: Store, half: HalfName) {
  const row = (await ctx.get(HALVES, half)) as unknown as FileRow | undefined;
  if (!row || "failed" in row) return undefined;
  const code = await kept(store, row);
  return { code, imports: row.imports, optional: row.optional ?? [] } satisfies BuiltModule;
}

function declaredBuilder(store: Store, run: RunDefinition): BuilderDef {
  return {
    id: DECLARED,
    kind: "reduce",
    inputs: [FACTS],
    // the runtime half alone: an edit of another runs no definition
    reads: [HALVES],
    outputs: [DECLARED, PROBLEMS],
    async run(ctx) {
      const runtime = await builtHalf(ctx, store, "runtime");
      if (!runtime) return;
      const { facts, problems } = await run(runtime.code);
      const read = ((await ctx.get(FACTS, FRAGMENT)) as unknown as Facts | undefined)?.facts.id;
      // the id its styles and its code are named by
      const other = facts && read && facts.id !== read;
      const all = other
        ? [
            ...problems,
            error(INDEX, `The definition's id is "${facts.id}" when it runs, not "${read}"`),
          ]
        : problems;
      reportProblems(ctx, DECLARED, all);
      const failed = all.some((p) => p.severity === "error");
      ctx.emit(
        DECLARED,
        FRAGMENT,
        (failed ? { ...FAILED } : { ...(facts ? { facts } : {}) }) as unknown as Json,
      );
    },
  };
}

function stylesBuilder(target: BuildTarget, store: Store, styles: BuildStyles): BuilderDef {
  return {
    id: STYLES,
    kind: "reduce",
    inputs: [FACTS],
    reads: [SOURCES, HALVES],
    outputs: [STYLES, PROBLEMS],
    async run(ctx) {
      const row = (await ctx.get(FACTS, FRAGMENT)) as unknown as Facts | undefined;
      const client = row?.facts.id && (await builtHalf(ctx, store, "client"));
      if (!row || !client) return;
      const heard = new Set<string>();
      try {
        const own = ownStyles(row.pkg.exports);
        const built = await styles(hearing(target.files, heard), row.facts.id, client, own);
        ctx.emit(STYLES, STYLES, await partOf(ctx, store, STYLES, built));
      } finally {
        await dependOn(ctx, heard);
      }
    },
  };
}

function archiveBuilder(store: Store): BuilderDef {
  return {
    id: ARCHIVES,
    kind: "reduce",
    inputs: [FACTS, HALVES, STYLES, DECLARED],
    outputs: [ARCHIVES, PROBLEMS],
    async run(ctx) {
      const row = (await ctx.get(FACTS, FRAGMENT)) as unknown as Facts | undefined;
      const built: Partial<Record<FileRole, ManifestFile>> = {};
      const stored: Partial<Record<FileRole, string>> = {};
      for (const role of [...HALF_NAMES, STYLES] as const) {
        const from = role === STYLES ? STYLES : HALVES;
        const file = (await ctx.get(from, role)) as unknown as FileRow | undefined;
        if (!file || "failed" in file) continue;
        ({ stored: stored[role], ...built[role] } = file);
      }
      const declared = (await ctx.get(DECLARED, FRAGMENT)) as unknown as DeclaredRow | undefined;
      // unread, or a part missing: the last good archive stays, and the problems say why
      if (!row?.facts.id || !declared || "failed" in declared) return;
      if (HALF_NAMES.some((name) => row.entries[name] && !built[name])) return;
      if (built.client && !built.styles) return;
      const files: Record<string, string> = {};
      const names: Record<string, string> = {};
      for (const { role, file } of Object.values(built)) {
        names[file] = stored[role] as string;
        files[file] = await kept(store, { file, stored: names[file] });
      }
      let manifest: FragmentManifest;
      try {
        const facts = { ...row.facts, ...declared.facts };
        manifest = fragmentManifest({
          pkg: row.pkg,
          facts,
          files: archiveFiles(facts, built),
          versions: row.versions,
        });
        checkCodeSize({ manifest: archiveOf(manifest), files });
      } catch (e) {
        reportProblems(ctx, ARCHIVES, [error("", (e as Error).message)]);
        return;
      }
      const { refused } = await store.commit(names, manifestText(manifest));
      if (refused)
        reportProblems(ctx, ARCHIVES, [
          {
            ...error("", `It is built, and the build before it still runs here: ${refused}`),
            severity: "warning",
          },
        ]);
      ctx.emit(ARCHIVES, FRAGMENT, manifest as unknown as Json);
    },
  };
}

/** The fragment builder's pipeline for one project; `store` keeps what is built, `half` bundles a half, `facts` reads the
 * definition, `run` runs it apart, `styles` makes a client half's styles. */
export function pipeline(
  target: BuildTarget,
  {
    half,
    facts,
    run,
    styles,
    store,
  }: { store: Store; half: BuildHalf; facts: ReadFacts; run: RunDefinition; styles: BuildStyles },
): BuilderDef[] {
  return [
    factsBuilder(target, facts),
    ...HALF_NAMES.map((name) => halfBuilder(target, store, name, half)),
    declaredBuilder(store, run),
    stylesBuilder(target, store, styles),
    archiveBuilder(store),
  ];
}
