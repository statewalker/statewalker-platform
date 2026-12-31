// What the two halves of the fragment agree on. The server part runs TypeScript, on the files the
// runtime half gives it (./programs.ts): those one caller sees of one project, a program. The
// runtime half sends all of them once, then what changed since.

import type { Failed } from "@statewalker/core.sdk";
import type { TypeScriptProject } from "./service.js";

/** What a program is asked, by the service's own names. */
export const ANSWERS = [
  "symbols",
  "diagnostics",
  "completions",
  "quickInfo",
  "definition",
  "references",
  "renames",
  "format",
  "signatures",
] as const;
export type Answers = Pick<TypeScriptProject, (typeof ANSWERS)[number]>;

/** What changed in a program's files. */
export interface Change {
  /** The revision it is a change of: 0 for a program of no file yet. Each change makes one. */
  since: number;
  put: [path: string, text: string][];
  removed: string[];
}

export interface Question {
  name: keyof Answers;
  /** What the service takes: the file's path, and an offset. */
  args: [path: string, offset?: number];
  /** The file as an editor has it, unsaved: for this question only. */
  text?: string;
}

/** The answer, with the packages the program imports and has no types of (`missing`), and those it was
 * given from the registry (`given`); or the program is not at the change's revision (the server part
 * slept, or keeps it no more): every file is sent again. */
export type Reply = { answer?: unknown; missing?: string[]; given?: string[] } | { behind: true };

/** The files of packages that the platform declares (`ModuleTypes`), by name. */
export type OwnTypes = Record<string, Readonly<Record<string, string>>>;

export interface TypeScriptWorkApi {
  /** Changes the files of the program `id`, then answers the question; none while more of its
   * files follow. */
  work(id: string, change: Change, question?: Question): Promise<Reply | Failed<"no-libs", object>>;
  /** Gets the types of `packages`, some of those the program `id` was missing, from the npm
   * registry, or of `own`, the platform's: the questions asked after are answered with them. */
  types(id: string, packages: string[], own?: OwnTypes): Promise<void>;
}

/** The most characters of files in one call: calls between a host's parts carry 32 MB at most. */
export const PART = 4_000_000;
