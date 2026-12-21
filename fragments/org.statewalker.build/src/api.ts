// The build fragment's public contract (statewalker/statewalker-root#859, the projects ADR's
// decision 11): builders are fragments, each contributing a `Builder` for a nature (a server
// bundle, client modules, Astro, notebooks). This fragment runs them on webrun-builder,
// incrementally and resumably, when the project change stream touches a project, keeps each
// builder's state in that builder fragment's own instance, writes the output to the manifest's
// output folder, and shows problems in a Problems view and progress through notifications and
// status. What a caller reads (status, problems) is only what they see.

import { declare, type Infer, s } from "@statewalker/core.kernel/schema";
import type { BuilderDef } from "@statewalker/webrun-builder";
import type { FilesApi } from "@statewalker/webrun-files";

export const ID = "org.statewalker.build";
const { command, adapter, change, viewObject } = declare(ID);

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

const SeveritySchema = s.enum(["error", "warning"]);
export type Severity = Infer<typeof SeveritySchema>;

const Count = s.integer({ minimum: 0 });

const problemFields = {
  /** The builder that found it (its id). */
  builder: s.string(),
  /** The path in the project ("src/a.ts"); empty when it is not about one file. */
  path: s.string(),
  line: s.optional(s.number()),
  column: s.optional(s.number()),
  severity: SeveritySchema,
  message: s.string(),
};
const ProblemSchema = s.object(problemFields);

/** A problem a build found: where (a path in the project, a line and column from 1), and what. */
export type Problem = Infer<typeof ProblemSchema>;

const ProjectProblemSchema = s.object({
  ...problemFields,
  /** The project's folder URI. */
  project: s.string(),
  /** The URI it is about: the file's, else the project's. */
  uri: s.string(),
});

/** A problem as a caller reads it: with its project, and the URI it is about (the file's, else
 * the project's), so the runtime's reply redaction drops it for a caller who may not read that. */
export type ProjectProblem = Infer<typeof ProjectProblemSchema>;

/** Where a build of one project by one builder stands. */
const State = s.enum(["idle", "queued", "running", "ok", "failed"]);
export type BuildState = Infer<typeof State>;

const BuildInfoSchema = s.object({
  /** The project's folder URI. */
  project: s.string({ description: "The project's folder URI" }),
  /** The project's name. */
  name: s.string(),
  builder: s.string({ description: "The builder's id" }),
  title: s.string({ description: "The builder's title" }),
  state: State,
  /** When the last run ended (ms). */
  at: s.optional(s.number()),
  /** The last run's tasks: run, and run in this run so far while running. */
  executed: s.optional(Count),
  /** How many problems it has now (errors and warnings). */
  problems: Count,
  errors: Count,
  /** The output folder's URI. */
  output: s.string(),
  /** Why the last run could not run at all (no esbuild, a config that does not hold). */
  error: s.optional(s.string()),
});
export type BuildInfo = Infer<typeof BuildInfoSchema>;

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

export const Builder = adapter<BuilderSpec>("builder");

/** The longest project name or URI a command takes, in characters. */
export const MAX_PROJECT = 2048;
/** The longest builder id a command takes, in characters. */
export const MAX_BUILDER = 256;

const project = s.string({
  minLength: 1,
  maxLength: MAX_PROJECT,
  description: `A project's name or its folder's URI (resource://…), at most ${MAX_PROJECT} characters`,
});
const builder = s.string({
  minLength: 1,
  maxLength: MAX_BUILDER,
  description: `A builder's id (org.statewalker.build-bundle), at most ${MAX_BUILDER} characters`,
});
const Builds = s.object({ builds: s.array(BuildInfoSchema) });
/** A project the caller does not see, or that does not exist: the same answer. */
const notFound = s.object({ project: s.string() }, { description: 'No project "{project}"' });
const tools = { expose: ["agent", "mcp"] as const };

/** Builds a project now (every builder it has, or `builder`), and waits for the builds; `full`
 * runs every task again. From now on, its changes build it again by themselves. */
export const Build = command("build", {
  title: "Build: Build a Project",
  ...tools,
  input: {
    project,
    builder: s.optional(builder),
    full: s.optional(s.boolean({ description: "Run every task again, not only what changed" })),
  },
  output: Builds,
  errors: { "not-found": notFound },
});
/** Where the builds of the projects the caller sees stand (one project's, with `project`). */
export const BuildStatus = command("status", {
  title: "Build: Status",
  access: "read",
  ...tools,
  input: { project: s.optional(project) },
  output: Builds,
  errors: { "not-found": notFound },
});
/** The problems of the projects the caller sees (one project's, with `project`), those of files
 * they may not read left out. */
export const ListProblems = command("problems", {
  title: "Build: Problems",
  access: "read",
  ...tools,
  input: { project: s.optional(project) },
  output: s.object({ problems: s.array(ProjectProblemSchema) }),
  errors: { "not-found": notFound },
});
/** Forgets a project's build state and empties its output folder; the next build is full. */
export const CleanBuild = command("clean", {
  title: "Build: Clean",
  ...tools,
  input: { project, builder: s.optional(builder) },
  output: s.object({
    cleaned: s.array(s.string(), { description: "The output folders' URIs it emptied" }),
  }),
  errors: { "not-found": notFound },
});

/** The build fragment's own gateway to its server part (ADR fragment-declaration-api): it starts
 * a build's job as the caller it was created for, and keeps, as the runtime, which job runs each
 * build. */
export interface BuildJobsApi {
  /** Starts build `key` as a job of the caller's (none: the runtime's own): its id. */
  start(title: string, key: string, params: { builder: string; project: string }): Promise<string>;
  /** The job that runs build `key` now, if one was started and has not been told it ended. */
  active(key: string): Promise<string | null>;
  /** Build `key`'s job `id` ended: it runs no more. */
  ended(key: string, id: string): Promise<null>;
}
export const BuildJobs = adapter<BuildJobsApi>("jobs");

/** Where the builds stand changed (a build queued, moved on, ended or cleaned): the open Problems
 * views reload, and their panels read them again as their members. `version` counts the changes. */
export const BuildsChanged = change<{ version: number }>("builds-changed");

// ---- the Problems view: a member's (`params.user`), filled as that member by the Show command
// and by each of its actions.

/** The Problems view's component (the client half's). */
export const PROBLEMS_PANEL = "BuildProblems";
/** The Problems view type (one object per member, `problemsView(user)`). */
export const PROBLEMS_TYPE = viewObject("problems").type;
export const PROBLEMS_VIEW_PREFIX = "build-problems-";
export const problemsView = (user: string) =>
  `${PROBLEMS_VIEW_PREFIX}${user ? encodeURIComponent(user) : "-"}`;

/** Opens the caller's Problems view. */
export const ShowProblems = command("show", {
  title: "Problems",
  access: "read",
  input: {},
  output: s.object({ surfaceId: s.string() }),
});
