// The fragment builder's public contract (statewalker/statewalker-root#1102): a project that holds
// a fragment's sources (`package.json`, `src/index.ts`, `src/api.ts`, …) built into an archive, as
// Node's tooling makes it (core.sdk archive.ts, the recipe both follow), by esbuild-wasm, on every
// host. The manifest names it: `builders: ["org.statewalker.build-fragment"]`. Building runs nothing
// of the project's code; installing the archive does, and stays the runtime's owner's step.

import { declare } from "@statewalker/core.sdk";
import type { BuiltModule, FragmentFacts, HalfName } from "@statewalker/core.sdk/archive";
import type { Problem } from "@statewalker/fragment.build/api";
import type { FilesApi } from "@statewalker/webrun-files";

export const ID = "org.statewalker.build-fragment";
const { adapter } = declare(ID);

/** The folder of the archive in the project's output folder: `fragment.json` and one module per half. */
export const ARCHIVE = "archive";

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

/** Reads a definition's facts from the text of `src/index.ts` and `src/api.ts`, never run. */
export type ReadFacts = (
  index: string,
  api: string | undefined,
) => Promise<{ facts?: FragmentFacts; problems: Problem[] }>;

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
}

/** The fragment's own gateway to its server part, reached as the runtime (a build is the
 * runtime's own work). */
export interface BuilderState {
  storage: FilesApi;
  half: BuildHalf;
  facts: ReadFacts;
}
export const State = adapter<BuilderState>("state");
