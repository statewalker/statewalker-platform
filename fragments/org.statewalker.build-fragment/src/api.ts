// The fragment builder's public contract (statewalker/statewalker-root#1102): a project that holds
// a fragment's sources (`package.json`, `src/index.ts`, `src/api.ts`, …) built into an archive, as
// Node's tooling makes it (core.sdk archive.ts, the recipe both follow), by esbuild-wasm, on every
// host. The manifest names it: `builders: ["org.statewalker.build-fragment"]`. Building runs none of the
// project's code with the host's authority: its definition alone is run, in a Worker with no bindings
// and no network, where the host has a Worker Loader. What it builds is committed to a git
// repository of the project's own builds (#966). Running it here stays the runtime's owner's decision.

import type { BuiltModule, FragmentFacts, HalfName } from "@statewalker/core.sdk/archive";
import { declare, s } from "@statewalker/core.sdk/schema";
import type { Problem } from "@statewalker/fragment.build/api";
import type { FilesApi } from "@statewalker/webrun-files";

export const ID = "org.statewalker.build-fragment";
const { adapter, command } = declare(ID);

const project = s.optional(
  s.string({
    minLength: 1,
    maxLength: 2048,
    description: "A project's name or its folder's URI; by default the one the caller works in",
  }),
);
const errors = { refused: s.object({ reason: s.string() }, { description: "{reason}" }) };

/** Makes a stable version of a fragment: its project built, its sources all committed, the build
 * tagged `<id>@<version>` in the project's repository of builds, for good. */
export const Release = command("release", {
  title: "Make a Stable Version",
  description:
    "Builds a fragment from its committed sources and keeps the result as the version package.json names.",
  categories: ["Development"],
  tags: ["build.run"],
  input: { project },
  output: s.object({
    id: s.string(),
    version: s.string(),
    commit: s.string({ description: "In the repository of builds" }),
    source: s.string({ description: "The commit of the sources" }),
    repository: s.string({ description: "The repository of builds" }),
  }),
  errors,
});

/** Asks the workspace's owner, in the Fragments view, to run a project's development builds here:
 * the one there is, and each new one as it is built. */
export const RunHere = command("run-here", {
  title: "Run in This Workspace",
  description: "Asks the owner of the workspace to run a project's fragment here as it is built.",
  categories: ["Workspace"],
  tags: ["fragments.manage"],
  input: { project },
  output: s.object({
    id: s.string(),
    repository: s.string(),
    surfaceId: s.string({ description: "The Fragments view, where the owner agrees" }),
  }),
  errors,
});

/** Makes a project that holds a small feature that works, to go on from (`FEATURE`,
 * templates.ts): `new-project` with its template chosen. */
export const NewFeature = command("new", {
  title: "New Feature (Fragment)…",
  description:
    "Makes a project with a feature of the application: a command in the View menu, to run in this workspace and change.",
  categories: ["Files"],
  tags: ["projects.write"],
  access: "write",
  input: {},
  output: s.object({ project: s.optional(s.string({ description: "The project's URI" })) }),
  errors,
});

/** The manifest's entry for this builder (every field optional). */
export interface FragmentBuildConfig {
  /** The platform modules the host shares with installed fragments: an import of another one is an
   * error at its file. Absent: every platform module is taken as shared, and the install checks. */
  shared?: string[];
  /** Packages the project's `node_modules` lacks come from the npm registry (default true). */
  npm?: boolean;
}

/** What building one half answers: its module, none when it failed, and its problems. */
export interface BuiltHalf {
  module?: BuiltModule;
  problems: Problem[];
}

/** Bundles `entry` of the project's `files` as the half `half`. */
export type BuildHalf = (
  files: FilesApi,
  half: HalfName,
  entry: string,
  config: FragmentBuildConfig,
) => Promise<BuiltHalf>;

/** Reads a definition's facts from the text of `src/index.ts` and `src/api.ts`, never run.
 * `versions`: those of the platform's packages this builder has. */
export type ReadFacts = (
  index: string,
  api: string | undefined,
) => Promise<{ facts?: FragmentFacts; problems: Problem[]; versions?: Record<string, string> }>;

/** Reads what only running the definition says, from the built runtime half `code`: nothing, where
 * the host can't run one (a warning says so). */
export type RunDefinition = (
  code: string,
) => Promise<{ facts?: FragmentFacts; problems: Problem[] }>;

/** Makes the styles of the fragment `id`, whose built client half is `client`; `own`: the
 * package's own stylesheet, among the project's `files`. */
export type BuildStyles = (
  files: FilesApi,
  id: string,
  client: BuiltModule,
  own: string | undefined,
) => Promise<BuiltHalf>;

/** Where a project's build is kept as it is made (`FragmentBuilds` of system.fragments, on the
 * project's repository of builds): each built file, by the name `write` gives it, then all of them
 * as one build, by their names in the archive. */
export interface Store {
  write(code: string): Promise<string>;
  read(stored: string): Promise<string | undefined>;
  commit(files: Record<string, string>, manifest: string): Promise<{ refused?: string }>;
}

/** The server part's own methods, beside its builder's state (`stateServer`). */
export interface FragmentServerApi {
  /** As `BuildHalf`, the files by the token they are lent under. */
  half(
    files: string,
    half: HalfName,
    entry: string,
    config: FragmentBuildConfig,
  ): Promise<BuiltHalf>;
  facts: ReadFacts;
  run: RunDefinition;
  styles(
    files: string,
    id: string,
    client: BuiltModule,
    own: string | undefined,
  ): Promise<BuiltHalf>;
}

/** The fragment's own gateway to its server part, reached as the runtime (a build is the
 * runtime's own work). */
export interface BuilderState {
  storage: FilesApi;
  half: BuildHalf;
  facts: ReadFacts;
  run: RunDefinition;
  styles: BuildStyles;
}
export const State = adapter<BuilderState>("state");
