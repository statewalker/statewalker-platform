// The build fragment's public contract (statewalker/statewalker-root#859, the projects ADR's
// decision 11): builders are fragments, each contributing a `Builder` for a nature (a server
// bundle, client modules, Astro, notebooks). This fragment runs them on webrun-builder,
// incrementally and resumably, when the project change stream touches a project, keeps each
// builder's state in that builder fragment's own instance, writes the output to the manifest's
// output folder, and shows problems in a Problems view and progress through notifications and
// status. What a caller reads (status, problems) is only what they see.

import { adapterToken, commandToken, type JsonSchema } from "@statewalker/core.kernel";
import type { BuilderDef } from "@statewalker/webrun-builder";
import type { FilesApi } from "@statewalker/webrun-files";

export const ID = "org.statewalker.build";

/** The output folder when the manifest names none, under the project's folder. */
export const DEFAULT_OUTPUT = "build";

/** A path the manifest names, refused unless it stays inside the project (statewalker/
 * statewalker-root#859): no URI (another mount), no absolute path, no `..`, no backslash, and no
 * dot segment (`.project/`, `.git`, what the sources leave out). Answers it relative to the
 * project ("dist/www"); an Error naming `what` otherwise. */
export function insideProject(raw: unknown, what: string): string {
  const text = String(raw ?? "");
  const refuse = (why: string) =>
    new Error(`The manifest's ${what} "${text}" ${why}: it must be a folder inside the project`);
  if (/^[a-z][a-z0-9+.-]*:/i.test(text)) throw refuse("is a URI");
  if (text.startsWith("/") || text.includes("\\")) throw refuse("is not a relative path");
  const parts = text.split("/").filter((s) => s && s !== ".");
  if (parts.some((s) => s === "..")) throw refuse("leaves the project");
  if (parts.some((s) => s.startsWith("."))) throw refuse("is in a hidden folder (.project, .git)");
  if (!parts.length) throw refuse("names the project itself");
  return parts.join("/");
}

/** A project's output folder, relative to it: its manifest's `output` (`insideProject`), else
 * `DEFAULT_OUTPUT`. What builders write and a previewer serves; throws for one that escapes. */
export function outputFolder(project: { manifest?: { output?: unknown } }): string {
  const raw = project.manifest?.output;
  if (raw === undefined || raw === null || raw === "") return DEFAULT_OUTPUT;
  return insideProject(raw, "output folder");
}

/** The collection of the files a builder's engine reads: one row per file of the project, keyed
 * by its path in the project ("src/a.ts"), valued by its fingerprint (size and content hash). */
export const SOURCES = "sources";
/** The collection a builder's tasks report their problems in: one row per task, keyed
 * `<builder def>:<task key>`, valued by `Problem[]` (`reportProblems`). A task that reports none
 * leaves no row, so a fixed problem goes away by itself. */
export const PROBLEMS = "problems";

export type Severity = "error" | "warning";

/** A problem a build found: where (a path in the project, a line and column from 1), and what. */
export interface Problem {
  /** The builder that found it (its id). */
  builder: string;
  /** The path in the project ("src/a.ts"); empty when it is not about one file. */
  path: string;
  line?: number;
  column?: number;
  severity: Severity;
  message: string;
}

/** A problem as a caller reads it: with its project, and the URI it is about (the file's, else
 * the project's), so the runtime's reply redaction drops it for a caller who may not read that. */
export interface ProjectProblem extends Problem {
  /** The project's folder URI. */
  project: string;
  uri: string;
}

/** Where a build of one project by one builder stands. */
export type BuildState = "idle" | "queued" | "running" | "ok" | "failed";

export interface BuildInfo {
  /** The project's folder URI. */
  project: string;
  /** The project's name. */
  name: string;
  builder: string;
  title: string;
  state: BuildState;
  /** When the last run ended (ms). */
  at?: number;
  /** The last run's tasks: run, and run in this run so far while running. */
  executed?: number;
  /** How many problems it has now (errors and warnings). */
  problems: number;
  errors: number;
  /** The output folder's URI. */
  output: string;
  /** Why the last run could not run at all (no esbuild, a config that does not hold). */
  error?: string;
}

/** One project as a builder builds it. Its files are read as the runtime (the build's own work),
 * its output is written there too, and reported to the change stream. */
export interface BuildTarget {
  project: { name: string; uri: string };
  /** The manifest's entry for this builder (`builders: [{ id, … }]`), or `{}`. */
  config: Record<string, unknown>;
  /** The project's folder: "/" is its root; the sources' keys are its paths without the "/". */
  files: FilesApi;
  /** The output folder: "/" is its root. */
  output: FilesApi;
  /** The output folder, relative to the project ("build"). */
  outputPath: string;
}

/**
 * What a builder fragment contributes, one per build kind:
 * `provide(Builder, { level: "workspace", create: () => spec })`. A project is built by it when
 * its natures hold the builder's `nature` or its manifest's `builders` name the builder's `id`.
 */
export interface BuilderSpec {
  /** Its fragment's id, or "<fragment id>/<name>". */
  id: string;
  title?: string;
  /** The nature it builds (default: `id`). */
  nature?: string;
  /** Its code's version: a new one runs every task again. */
  version?: string;
  /** Where its engines keep their state: its own instance's storage (`instanceStorage(f)`,
   * `./builder`). One folder per project in it. */
  storage: FilesApi;
  /** Its webrun-builder pipeline for one project: builders reading `SOURCES` (and the files of
   * `target.files`), writing `target.output` and reporting `PROBLEMS`. */
  pipeline(target: BuildTarget): BuilderDef[];
}

export const Builder = adapterToken<BuilderSpec>(`${ID}/builder`);

const object = (properties: Record<string, JsonSchema>, required: string[] = []): JsonSchema => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});
const project: JsonSchema = {
  type: "string",
  description: "A project's name or its folder's URI (resource://…)",
};
const builder: JsonSchema = { type: "string", description: "A builder's id" };
const tools = { expose: ["agent", "mcp"] as const };

/** Builds a project now (every builder it has, or `builder`), and waits for the builds; `full`
 * runs every task again. From now on, its changes build it again by themselves. */
export const Build = commandToken<
  { project: string; builder?: string; full?: boolean },
  { builds: BuildInfo[] }
>(`${ID}/build`, {
  ...tools,
  input: object({ project, builder, full: { type: "boolean" } }, ["project"]),
});
/** Where the builds of the projects the caller sees stand (one project's, with `project`). */
export const BuildStatus = commandToken<{ project?: string }, { builds: BuildInfo[] }>(
  `${ID}/status`,
  { access: "read", ...tools, input: object({ project }) },
);
/** The problems of the projects the caller sees (one project's, with `project`), those of files
 * they may not read left out. */
export const ListProblems = commandToken<{ project?: string }, { problems: ProjectProblem[] }>(
  `${ID}/problems`,
  { access: "read", ...tools, input: object({ project }) },
);
/** Forgets a project's build state and empties its output folder; the next build is full. */
export const CleanBuild = commandToken<
  { project: string; builder?: string },
  { cleaned: string[] }
>(`${ID}/clean`, {
  ...tools,
  input: object({ project, builder }, ["project"]),
});

// ---- the Problems view: a member's (`params.user`), filled as that member by the Show command
// and by each of its actions.

/** The Problems view's component (the client half's). */
export const PROBLEMS_PANEL = "BuildProblems";
export const PROBLEMS_TYPE = `${ID}/problems`;
export const PROBLEMS_VIEW_PREFIX = "build-problems-";
export const problemsView = (user: string) =>
  `${PROBLEMS_VIEW_PREFIX}${user ? encodeURIComponent(user) : "-"}`;

/** Opens the caller's Problems view. */
export const ShowProblems = commandToken<Record<string, never>, { surfaceId: string }>(
  `${ID}/show`,
  { access: "read", input: object({}) },
);
