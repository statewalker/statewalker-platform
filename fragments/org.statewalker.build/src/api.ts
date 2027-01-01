// The build fragment's public contract (statewalker/statewalker-root#859, the projects ADR's
// decision 11): builders are fragments, each contributing a `Builder` for a nature (a server
// bundle, client modules, Astro, notebooks). This fragment runs them on webrun-builder,
// incrementally and resumably, when the project change stream touches a project, keeps each
// builder's state in that builder fragment's own instance, writes the output to the manifest's
// output folder, and shows problems in a Problems view and progress through notifications and
// status. What a caller reads (status, problems) is only what they see.

import { declare, type Infer, s } from "@statewalker/core.sdk/schema";
import type { SectionPlace, UnreadableReason } from "@statewalker/system.files/api";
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
  /** It judges the project after the other builds (tests): no output of theirs is in question when
   * it fails. */
  last: s.optional(s.boolean({ description: "It runs after the other builds and judges them" })),
  /** The project changed since its last run, which another build that failed holds back (`last`):
   * what it said then is no problem of now. */
  waits: s.optional(
    s.boolean({ description: "It has not run since a change, because another build failed" }),
  ),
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
  /** Another folder of the project, by its path in it, for a builder that writes something of its own
   * there (a repository of builds): written, as the output is, where the build's starter may write.
   * Not a source, so a hidden folder (`.name`). */
  place(path: string): FilesApi;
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
  /** It judges what the others built (tests): it runs after the project's other builders, and only
   * once none of them failed. A run of it ends, between two tasks, as soon as the project changes. */
  last?: boolean;
  /** Where its engines keep their state: its own instance's storage (`instanceStorage(f)`,
   * `./builder`). One folder per project in it. */
  storage: FilesApi;
  /** Its webrun-builder pipeline for one project: builders reading `SOURCES` (and the files of
   * `target.files`), writing `target.output` and reporting `PROBLEMS`. */
  pipeline(target: BuildTarget): BuilderDef[];
  /** The page of its output that the source `path` becomes ("notes/a.md" → "notes/a.html"), for a
   * builder whose sources are read as pages; undefined for any other source. */
  pageOf?(path: string): string | undefined;
}

export const Builder = adapter<BuilderSpec>("builder");

/** Which files of the projects become pages (`BuilderSpec.pageOf`). */
export interface PagesApi {
  /** The page in its project's output that the file `uri` becomes, built or not yet. */
  of(uri: string): Promise<{ project: string; page: string } | undefined>;
}
export const Pages = adapter<PagesApi>("pages");

/** The longest project name or URI a command takes, in characters. */
export const MAX_PROJECT = 2048;
/** The longest builder id a command takes, in characters. */
export const MAX_BUILDER = 256;

const project = s.string({
  minLength: 1,
  maxLength: MAX_PROJECT,
  description: `A project's name or its folder's URI (resource://…), at most ${MAX_PROJECT} characters`,
});
/** The project a command acts on when it names none: the one its caller works in. */
const chosen = s.string({
  minLength: 1,
  maxLength: MAX_PROJECT,
  description: `A project's name or its folder's URI (resource://…), at most ${MAX_PROJECT} characters; by default the one the caller works in`,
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

/** Builds a project now (the one its caller works in, unless it names one; every builder it has, or
 * `builder`), and waits for the builds; `full`
 * runs every task again. From now on, its changes build it again by themselves. */
export const Build = command("build", {
  title: "Build Project",
  description: "Builds a project now and waits for the result.",
  categories: ["Development"],
  tags: ["build.run"],
  keywords: ["compile", "bundle", "make", "publish"],
  ...tools,
  input: {
    project: s.optional(chosen),
    builder: s.optional(builder),
    full: s.optional(s.boolean({ description: "Run every task again, not only what changed" })),
    unasked: s.optional(
      s.boolean({ description: "No person asked for it: nobody is told that it is done" }),
    ),
  },
  output: Builds,
  errors: { "not-found": notFound },
});
/** Builds the project its caller works in again from nothing: `Build` with `full`, for the menu. */
export const RebuildProject = command("rebuild", {
  title: "Rebuild Project",
  categories: ["Development"],
  tags: ["build.run"],
  input: {},
  output: Builds,
  errors: { "not-found": notFound },
});
/** Where the builds of the projects the caller sees stand (one project's, with `project`). */
export const BuildStatus = command("status", {
  title: "Build: Status",
  description: "Tells where the builds of the projects stand.",
  categories: ["Development"],
  tags: ["build.read"],
  keywords: ["compile", "progress"],
  access: "read",
  embed: "at-once",
  ...tools,
  input: { project: s.optional(project) },
  output: Builds,
  errors: { "not-found": notFound },
});
/** The tag of a command that asks for help with what is wrong in a project (`{ project }` in): the
 * Problems view offers it beside a build with errors. */
export const FIXES = "code.fix";
/** The tag of a command that checks one file (`{ uri }` in, `{ diagnostics }` out): the Problems
 * view asks it about each file open in an editor. */
export const CHECKS = "code.problems";

/** The problems of the projects the caller sees (one project's, with `project`), those of files
 * they may not read left out. */
export const ListProblems = command("problems", {
  title: "Build: Problems",
  description: "Lists the errors and warnings that the builds found, with their files and lines.",
  categories: ["Development"],
  tags: ["build.read"],
  keywords: ["errors", "warnings", "compile"],
  access: "read",
  embed: "at-once",
  ...tools,
  input: { project: s.optional(project) },
  output: s.object({ problems: s.array(ProjectProblemSchema) }),
  errors: { "not-found": notFound },
});
/** Forgets a project's build state and empties its output folder; the next build is full. */
export const CleanBuild = command("clean", {
  title: "Clean Project",
  description: "Empties a project's build output, so that the next build starts from nothing.",
  categories: ["Development"],
  tags: ["build.run"],
  keywords: ["reset", "output"],
  ...tools,
  input: { project: s.optional(chosen), builder: s.optional(builder) },
  output: s.object({
    cleaned: s.array(s.string(), { description: "The output folders' URIs it emptied" }),
  }),
  errors: { "not-found": notFound },
});

/** How a builder is chosen for a project. */
const BuilderInfoSchema = s.object({
  id: s.string({ description: "The builder's id" }),
  title: s.string(),
  nature: s.string({ description: "The kind of project it builds by itself" }),
  /** With a project: whether it builds it, and why. */
  on: s.optional(s.boolean({ description: "Whether it builds the project" })),
  by: s.optional(
    s.enum(["nature", "manifest"], {
      description: "What says so: the project's nature, or its manifest",
    }),
  ),
  config: s.optional(
    s.record(s.unknown(), { description: "The options that the project gives it" }),
  ),
});
export type BuilderInfo = Infer<typeof BuilderInfoSchema>;

const severalProjects = s.object(
  { projects: s.string() },
  { description: "Several projects have this name. Say which one by its folder: {projects}" },
);

/** The builders there are, and (with `project`) which of them build it, with their options. */
export const ListBuilders = command("list-builders", {
  title: "Build: Builders",
  description:
    "Lists the builders there are, and which of them build a project, why, and with what options.",
  categories: ["Development"],
  tags: ["build.read"],
  keywords: ["compiler", "bundler", "options", "available"],
  access: "read",
  embed: "at-once",
  ...tools,
  input: { project: s.optional(project) },
  output: s.object({
    builders: s.array(BuilderInfoSchema),
    steps: s.array(s.string(), {
      description:
        "The steps that read every project's files, for the search and others: their ids",
    }),
  }),
  errors: { "not-found": notFound, "several-projects": severalProjects },
});
/** Turns a builder of a project on or off, or gives it other options, in the project's
 * manifest. What it has built stays (`CleanBuild` removes it). */
export const ConfigureBuilder = command("configure-builder", {
  title: "Build: Configure a Builder",
  description:
    "Turns a builder on or off for a project, or gives it other options. What it has built stays.",
  categories: ["Development"],
  tags: ["build.manage"],
  keywords: ["enable", "disable", "options", "settings"],
  access: "write",
  ...tools,
  input: {
    project,
    builder,
    on: s.optional(s.boolean({ description: "Whether it builds the project" })),
    config: s.optional(
      s.record(s.unknown(), {
        description: "Its options, in place of those it has; an empty object for none",
      }),
    ),
  },
  output: s.object({ builder: BuilderInfoSchema }),
  errors: {
    "not-found": notFound,
    "several-projects": severalProjects,
    "no-builder": s.object({ builder: s.string() }, { description: 'No builder "{builder}"' }),
    "bad-manifest": s.object(
      {},
      { description: "The project's manifest is damaged: it is to be put right by hand" },
    ),
  },
});

/** What a new project can start from, one per kind (`provide(ProjectTemplate, { level: "workspace",
 * facts, create: () => template })`). */
export interface ProjectTemplateSpec {
  /** Its fragment's id, or "<fragment id>/<name>". */
  id: string;
  /** Its title and a few words on it, in English. The fragment's sidecar has the others, under
   * `template.<name>.title` and `template.<name>.description` (`template.title` for an id with no
   * name). */
  title: string;
  description: string;
  /** Its place among the others, the smallest first. */
  order?: number;
  /** The natures its project needs: it is offered where all of them are. None: wherever it is
   * provided. */
  natures?: string[];
  /** The file that the person who made the project is shown. */
  open: string;
  /** The project's files by their path in it, its `.project/manifest.json` among them. */
  files(name: string): Record<string, string>;
}
export const ProjectTemplate = adapter<ProjectTemplateSpec>("project-template");

/** What a new project can start from here, in the caller's language. */
export const ListTemplates = command("templates", {
  title: "Templates of Projects",
  description: "Lists what a new project can start from, the first being the usual one.",
  categories: ["Files"],
  tags: ["projects.read"],
  access: "read",
  ...tools,
  output: s.object({
    templates: s.array(
      s.object({
        id: s.string(),
        title: s.string(),
        description: s.string({ description: "A few words on it" }),
      }),
    ),
  }),
});

/** Makes a project that works, from one of the templates that fragments provide. */
export const NewProject = command("new-project", {
  title: "New Project…",
  description:
    "Makes a project from a template (a dashboard, a report, a small API…) and builds it. The name and the template are asked for when no name is given. Of an unknown template, the error lists those there are.",
  categories: ["Files"],
  tags: ["projects.write"],
  keywords: ["create", "template", "sample", "example", "start", "dashboard", "report", "api"],
  access: "write",
  ...tools,
  input: {
    uri: s.optional(
      s.string({
        maxLength: MAX_PROJECT,
        description:
          "The folder it is made in (resource://<storage>/<path>); by default the one in view",
      }),
    ),
    name: s.optional(
      s.string({
        maxLength: 200,
        description: "The project's name, and its folder's; asked in a dialog when absent",
      }),
    ),
    template: s.optional(
      s.string({ maxLength: MAX_BUILDER, description: "The template's id; by default the first" }),
    ),
  },
  output: s.union([
    s.object({
      project: s.string({ description: "The project's folder" }),
      template: s.string({ description: "The template's id" }),
    }),
    s.object({ cancelled: s.boolean() }),
  ]),
  errors: {
    "not-a-name": s.object({ name: s.string() }, { description: 'Not a name: "{name}"' }),
    exists: s.object({ uri: s.string() }, { description: "{uri} exists already" }),
    "no-storage": s.object({}, { description: "There is no storage to make a project in" }),
    "no-template": s.object(
      { template: s.string(), templates: s.string() },
      { description: 'No template "{template}". There are: {templates}' },
    ),
  },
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

/** Contributed by a fragment that knows of problems the builds do not find: a script that makes a
 * project's data and fails when it runs. Asked as the runtime; a caller reads of them those of the
 * files they see. */
export interface ProblemSourceSpec {
  /** Those of the project whose folder is `uri`. */
  problems(uri: string): Promise<Problem[]>;
}
export const ProblemSource = adapter<ProblemSourceSpec>("problem-source");

/** What a `ProblemSource` answers for a project changed: the open Problems views read again. */
export const ProblemsChanged = change<{ project: string }>("problems-changed");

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
  categories: ["Development"],
  tags: ["build", "development"],
  access: "read",
  input: {},
  output: s.object({ surfaceId: s.string() }),
});

// ---- the chain: what is derived from every project's files, step by step ----------------------
//
// A builder makes a project's output; the chain makes what the platform itself derives from the
// files: their text, its pieces, an index of them. One webrun-builder engine per project runs the
// steps of every fragment (`Step`), so a step reads what the ones before it made, and a changed
// file runs only what depends on it. This fragment gives the first two, "extract" and "split".

/** The collection "extract" writes: one row per file, keyed by its path (`ContentRow`). */
export const CONTENT = "content";
/** The collection "split" writes: one row per file read, keyed by its path (`PiecesRow`). */
export const PIECES = "pieces";
/** The collection of what each file is about, in few words, keyed by its path (`SummaryRow`). This
 * fragment writes none: another's step may, and the search finds a file by it too. */
export const SUMMARIES = "summaries";
/** The chain's own steps. */
export const EXTRACT = "org.statewalker.build/extract";
export const SPLIT = "org.statewalker.build/split";

/** What "extract" found of a file: its text's fingerprint, or why it has none ("kind": no
 * `MarkdownAdapter` reads such a file). */
export type ContentRow = { hash: string; sections: number } | { unread: UnreadableReason | "kind" };
/** What "split" made of a file: its pieces' fingerprint and how many there are. */
export type PiecesRow = { hash: string; pieces: number };

/** What a file is about: a few sentences, and words one may look for it by. A model wrote them: they
 * tell where to look, and prove nothing. */
export type SummaryRow = { text: string; topics: string[] };

/** A section of a file as "extract" keeps it. */
export interface StoredSection {
  /** Its key in the document, and in a citation of it. */
  key: string;
  title: string;
  level: number;
  place: SectionPlace;
  /** Its Markdown is one block of code, or data, and the section has no heading. */
  code?: boolean;
  markdown: string;
}

/** A piece of a section, short enough for an index or a model. */
export interface DocumentPiece {
  section: string;
  /** Its number in its section, from 0. */
  part: number;
  title: string;
  /** Where its section is in the file. */
  place: SectionPlace;
  /** Of a block of code or data (`StoredSection.code`): the first piece opens it, the last closes it. */
  code?: boolean;
  text: string;
}

/** One project (or a mount's files outside its projects) as a step works on it. It is the
 * runtime's own work: what it makes may come from files a member can't read, and whoever shows it
 * to someone leaves those out. */
export interface StepTarget {
  project: { name: string; uri: string };
  /** A folder of the step's own for this project, for what is too large for a row; emptied when
   * the step's version changes. */
  storage: FilesApi;
  /** What "extract" and "split" kept of a file (read the row of `CONTENT` or `PIECES` first, so
   * that the engine knows the task depends on it). */
  sections(path: string): Promise<StoredSection[] | undefined>;
  pieces(path: string): Promise<DocumentPiece[] | undefined>;
}

/**
 * What a fragment adds to the chain: `provide(Step, { level: "workspace", create: () => spec })`.
 * Its builders read the collections of the steps before it (`CONTENT`, `PIECES`, another
 * fragment's), never the files, and emit their own. They run in the order of what they read; of
 * two that could both run, that of the fragment declared first does. Up to `batch` of a builder's
 * tasks run as one piece of work, which the next change of the project waits for, as does who asks
 * for another step's products: a task that may take minutes (a model's answer) belongs in a job of
 * the fragment's own, which listens to `Products.onChange`.
 */
export interface StepSpec {
  /** Its fragment's id, or "<fragment id>/<name>". */
  id: string;
  /** Its code's version (and its settings'): a new one runs its builders again, and what depends
   * on them only where the result is another. A function is asked each time the chain is opened
   * (the runtime woke, or `Products.refresh`), and told which project it is opened for. */
  version?: string | ((project: StepTarget["project"]) => Promise<string>);
  /** How many of a builder's tasks run as one piece of work, 1 to 32 (32 when absent): fewer for
   * slow ones, since a change waits for all of them. */
  batch?: number;
  /** Its webrun-builder builders, each id its own or "<id>/<name>"; none while it is turned off
   * (turned on again, it runs on every file). */
  builders(target: StepTarget): BuilderDef[] | Promise<BuilderDef[]>;
}
export const Step = adapter<StepSpec>("step");

/** A step that failed on a file: tried again when the file changes or the runtime wakes. */
export interface StepFailure {
  step: string;
  path: string;
  error: string;
}

/** What to look at again, for `Products.ready`: the files at or under `path` (a path in the project;
 * all when absent). `force`: read them again even when they look the same, and run every step on
 * them again. */
export interface Again {
  path?: string;
  force?: boolean;
}

/** How a project's files stand in the chain. */
export interface ProductsState {
  /** When they were last compared with it since the runtime woke (ms), if ever. */
  scanned?: number;
  /** It has more files than a scan takes: the products are not of all of them. */
  partial: boolean;
  /** Its files are read, or its steps run, now. */
  working: boolean;
}

/** The chain's products as a caller reads them: rows and files they may not see left out. A
 * project is named by its folder's URI, a mount's files outside its projects by the mount's. */
export interface ProductsApi {
  /** Brings a project's products up to date with its files, and waits for `steps` (their ids; all
   * when absent) and those they build on: a slower step goes on by itself. From then on the
   * project follows its changes while the runtime is awake. `again`: files to look at now, however
   * short ago they were. */
  ready(project: string, steps?: readonly string[], again?: Again): Promise<void>;
  /** As it stands now, with nothing brought up to date. */
  state(project: string): Promise<ProductsState>;
  /** A step has another version, or was turned on or off: the projects in use go on with the steps
   * as they are now. */
  refresh(): void;
  /** The rows of a collection keyed by file paths. */
  rows<T = unknown>(project: string, collection: string): Promise<{ path: string; value: T }[]>;
  sections(project: string, path: string): Promise<StoredSection[] | undefined>;
  pieces(project: string, path: string): Promise<DocumentPiece[] | undefined>;
  failures(project: string): Promise<StepFailure[]>;
  /** Hears each time a project's products moved on (its URI). */
  onChange(listener: (project: string) => void): () => void;
}
export const Products = adapter<ProductsApi>("products");
