// The scripts fragment's public contract (statewalker/statewalker-root#1143, #1147): TypeScript files
// of a project that run on the platform. A project of the nature "Scripts" is built as its files
// change; a file with a default export is a script, and running it calls that function in a Worker of
// its own with the input given. Each run is kept: its answer, its log, its error with the place in
// the source.

import type { Failed, VisitAnswer, VisitRequest } from "@statewalker/core.sdk";
import { SENDS_OUT } from "@statewalker/core.sdk";
import { declare, type Infer, s } from "@statewalker/core.sdk/schema";
import { ASK_FIRST } from "@statewalker/fragment.assistant/api";
import type { ModelApi } from "@statewalker/system.agents/api";
import { AGENT_ASKED } from "@statewalker/system.workbench/api";
import type { ScriptGrant } from "./grant.js";
import type { MadeDataApi } from "./made-data.js";

export type { MadeDataApi };

export const ID = "org.statewalker.scripts";
const { key: keyOf, command, adapter, change, viewObject } = declare(ID);

/** The limits of the runs, each a setting of the runtime. */
export interface Limits {
  /** How long a run may take, in seconds. */
  seconds: number;
  /** The lines of one run's log that are kept; the others are counted. */
  lines: number;
  /** How long runs are kept, in days. */
  days: number;
  /** The least time between two scheduled runs of a script, in minutes. */
  minutes: number;
}
export const DEFAULT_LIMITS: Limits = { seconds: 60, lines: 1000, days: 10, minutes: 1 };
/** The longest prompt of the model, its instructions or a question, and the longest schema, in
 * characters. */
export const MAX_PROMPT = 200_000;
export const MAX_SCHEMA = 20_000;
/** The least and the most tokens that a limit of the model may be. */
export const MIN_TOKENS = 1000;
export const MAX_TOKENS = 1_000_000_000;
/** The longest line of a log and the longest answer that are kept, in characters. */
export const MAX_LINE = 4000;
export const MAX_ANSWER = 200_000;
/** The most lines a log may keep, whatever its setting, and the most characters. */
export const MOST_LINES = 5000;
export const MAX_LOG = 5_000_000;
/** How many versions of a project's scripts are kept. */
export const KEPT_VERSIONS = 20;
/** The most runs `ListRuns` answers. */
export const MAX_RUNS = 200;
/** The most rows a query of a person or an agent answers. */
export const MAX_ROWS = 500;
/** How many of the others are counted, at most. */
export const MAX_COUNTED = 100_000;
/** The largest blob, in bytes. */
export const MAX_BLOB = 10_000_000;
/** The largest request and answer of a page, in bytes. */
export const MAX_BODY = 10_000_000;
/** How many of the requests a project's page answered are kept as runs, and how many it answers at
 * a time. */
export const KEPT_REQUESTS = 500;
export const AT_A_TIME = 6;
/** How many requests of visitors wait for that at most; the next are turned away. */
export const MAX_WAITING = 100;
/** The entries of a folder that a script is told of, and how often a run may write or call. */
export const MAX_LISTED = 1000;
export const MAX_ACTS = 1000;
/** The most variables of a project, and the longest value, in characters. */
export const MAX_VARIABLES = 100;
export const MAX_VALUE = 20_000;
/** The most data sources of a project. */
export const MAX_SOURCES = 50;

// ---- what gives a script its typed rows ------------------------------------------------------------

/** Typed rows from documents, for `ai.extract`: a fragment above provides it. It works as the
 * runtime: who asks says which files may be read. */
export interface RowsFromFilesApi {
  /** Reads a few documents that were not read yet, and answers the rows once none is left. */
  from(
    asked: {
      /** The project whose scripts ask. */
      project: string;
      /** As a collection names them: `<project>/<path>`, with masks. */
      files: string[];
      fields: AiField[];
      options: AiExtractOptions;
      /** It goes on: what failed before is not asked again. */
      going: boolean;
    },
    by: {
      taken(uri: string): boolean;
      model: ModelApi["step"];
      /** The tokens that may still be used. */
      left: number;
    },
  ): Promise<
    | { more: number }
    | {
        rows: { uri: string; row: Record<string, unknown> }[];
        problems: { uri: string; field?: string; message: string }[];
        leftOut: number;
      }
  >;
}
export const RowsFromFiles = adapter<RowsFromFilesApi>("rows-from-files");

// ---- the databases of a project, for other fragments -------------------------------------------------

/** A statement in its parts: a value stands between each two. */
export interface Statement {
  sql: readonly string[];
  values: readonly unknown[];
}
export interface ProjectDatabase {
  dialect: "sqlite" | "postgres";
  /** Runs all of them or none, and answers the rows of each. */
  transaction(statements: readonly Statement[]): Promise<Record<string, unknown>[][]>;
}
/** The databases that an administrator connected to a project, for its fragments' own work. It works
 * as the runtime: who asks says first what its caller may do. */
export interface ProjectDatabasesApi {
  /** The one that the project at `uri` names so; `refused`: why there is none. */
  of(uri: string, name: string): Promise<ProjectDatabase | { refused: string }>;
}
export const ProjectDatabases = adapter<ProjectDatabasesApi>("databases");

// ---- what a script is given ----------------------------------------------------------------------

/** A script's second argument: `export default async (input, { sql, blobs, files, vars }: ScriptContext) => …`. */
export interface ScriptContext {
  sql: ScriptSql;
  blobs: ScriptBlobs;
  files: ScriptFiles;
  /** Runs a command that the project's grant names, and answers what it answers. */
  call<T = unknown>(command: string, input?: unknown): Promise<T>;
  /** The project's variables, by name; undefined for one that is not set. A secret is given only to
   * a script whose files write its name. */
  vars: Readonly<Record<string, string | undefined>>;
  /** The project's data sources, by the names its manifest gives them. Each has what its kind has;
   * one that is not connected refuses. */
  sources: Readonly<Record<string, ScriptSource>>;
  /** The owner's language model. It refuses until the project's manifest asks for it
   * (`"scripts": { "ai": true }`) and an administrator allows it. */
  ai: ScriptAi;
}
/** The owner's model: its key and its name stay on the platform's side. Each request counts against
 * the project's limit, and against a visitor's where a page is answered; one past a limit refuses. */
export interface ScriptAi {
  /** What the model answers. */
  text(prompt: string, options?: AiOptions): Promise<string>;
  /** Data that fits a JSON Schema of an object (plain ones: no `pattern`, no `$ref`): what does not fit is refused. */
  data<T = Record<string, unknown>>(
    prompt: string,
    schema: Record<string, unknown>,
    options?: AiOptions,
  ): Promise<T>;
  /** An answer from documents alone: those of a folder of the project ("docs"), of a file, of a
   * collection ("papers.collection.json"), or of a data source that is a folder. */
  ask(about: string | { source: string; path?: string }, question: string): Promise<AiAnswer>;
  /** Typed rows from documents, one of each or, with `each`, one of each thing in them. `files` are
   * paths and masks in the project ("invoices/**\/*.pdf", "!invoices/drafts") or in a data source that
   * is a folder. What was read is kept: a document is read again only when its words or the fields
   * changed, and a run that was stopped goes on where it was. */
  extract<T = Record<string, string | number | boolean | unknown[] | null>>(
    files: string | string[] | { source: string; path?: string | string[] },
    fields: AiField[],
    options?: AiExtractOptions,
  ): Promise<AiRows<T>>;
}
/** One thing to find in a document: a column of the rows. */
export interface AiField {
  /** Letters without accents, digits and "_", a letter first. */
  name: string;
  /** A decimal is given as its digits ("1234.50"), a date as "2026-03-31", a datetime with its time. */
  type: "text" | "integer" | "decimal" | "boolean" | "date" | "datetime" | "choice";
  /** What is expected: the model reads it. */
  description?: string;
  /** What a choice chooses from. */
  options?: string[];
  example?: string;
  required?: boolean;
  unit?: string;
  minimum?: number;
  maximum?: number;
  /** Of a decimal: how many digits stand after the point (2 when absent). */
  digits?: number;
  /** Any number of values instead of one. Not of a boolean. */
  list?: boolean;
}
export interface AiExtractOptions {
  /** What one row is, "one line of the invoice"; without it, a document gives one row. */
  each?: string;
  /** Told to the model for all fields. */
  about?: string;
  /** The owner's strong model confirms each yes and helps where the checks fail: dearer. */
  larger?: boolean;
}
export interface AiRows<T> {
  /** A value that the document does not say is null. `_file` is the document's path. */
  rows: (T & { _file: string })[];
  /** What could not be read or did not pass the checks. */
  problems: { file: string; field?: string; message: string }[];
  /** How many documents are left out, as some members of the project may not read them. */
  leftOut: number;
}
export interface AiOptions {
  /** Instructions, which come before the prompt. */
  system?: string;
  /** `strong`, the default, writes and reasons; `fast` is for many small requests. */
  use?: "fast" | "strong";
  /** The longest answer, in tokens: 4096 by default. */
  maxTokens?: number;
}
export interface AiAnswer {
  /** With [1], [2]… after what each source says; empty when nothing there matches. */
  text: string;
  /** What it cites, in the order of those numbers. */
  sources: {
    /** The file, by its path in the project, or in the data source `source`. */
    path: string;
    source?: string;
    title: string;
    snippet: string;
    /** Its place: lines, a page, a slide, a second of a recording, or rows of a sheet. */
    startLine?: number;
    endLine?: number;
    page?: number;
    slide?: number;
    time?: number;
    sheet?: string;
    startRow?: number;
    endRow?: number;
  }[];
}
/** A data source: its key and its address stay on the platform's side. */
export interface ScriptSource {
  /** Of a web service: `path` under its address, with its key added. */
  fetch(path?: string, init?: RequestInit): Promise<Response>;
  /** Of a database: a statement and its values, or a template whose parts are values, in the
   * database's own SQL. It answers the rows. */
  sql: ScriptQuery;
  /** Of a folder. */
  read: ScriptFiles["read"];
  list: ScriptFiles["list"];
  write: ScriptFiles["write"];
  delete: ScriptFiles["delete"];
}
/** The project's files, by their paths in it ("notes/today.md"); no name that begins with a dot.
 * Writing and deleting take the project's grant. */
export interface ScriptFiles {
  /** The file as a `Response` (`.text()`, `.json()`, `.arrayBuffer()`), undefined for none. */
  read(path: string): Promise<Response | undefined>;
  write(
    path: string,
    value: string | ArrayBuffer | ArrayBufferView | Blob | Response,
  ): Promise<void>;
  /** Whether there was one. */
  delete(path: string): Promise<boolean>;
  /** What a folder holds, the project's by default. */
  list(folder?: string): Promise<{ name: string; path: string; folder: boolean; size?: number }[]>;
}
type SqlRow = Record<string, unknown>;
export interface ScriptQuery {
  <T = SqlRow>(statement: string, ...values: unknown[]): Promise<T[]>;
  <T = SqlRow>(statement: TemplateStringsArray, ...values: unknown[]): Promise<T[]>;
}
/** The project's SQLite database. A statement and its values (`?`), or a template whose parts are
 * values: `` sql`select * from notes where id = ${id}` ``. It answers the rows. */
export interface ScriptSql extends ScriptQuery {
  /** Several statements, each with its values, applied whole or not at all; the rows of each. */
  batch(statements: (string | [statement: string, ...values: unknown[]])[]): Promise<SqlRow[][]>;
}
/** The project's blobs: bytes or texts by key. */
export interface ScriptBlobs {
  /** The blob as a `Response` (`.text()`, `.json()`, `.arrayBuffer()`), undefined for none. */
  get(key: string): Promise<Response | undefined>;
  put(key: string, value: string | ArrayBuffer | ArrayBufferView | Blob | Response): Promise<void>;
  /** Whether there was one. */
  delete(key: string): Promise<boolean>;
  list(prefix?: string): Promise<{ key: string; size: number; at: number }[]>;
}

// ---- the contract --------------------------------------------------------------------------------

const Count = s.integer({ minimum: 0 });

/** What agents have too, here and over MCP. Not theirs: the grant, the variables, erasing all data,
 * and what opens a view. */
const tools = { expose: ["agent", "mcp"] as const };

/** Whether scripts run on this host: `off`, a server where they could read its files and its
 * environment, until its operator turns them on; `none`, a host that loads no Worker (plain Node). */
const HostSchema = s.enum(["on", "off", "none"]);
export type ScriptsHost = Infer<typeof HostSchema>;

/** Where a run stands: `interrupted`, the host stopped while it ran; `waiting`, its schedule came
 * and a secret it needs is locked: it has not started. */
const StateSchema = s.enum(["running", "ok", "failed", "stopped", "interrupted", "waiting"]);
export type RunState = Infer<typeof StateSchema>;

const ErrorSchema = s.object({
  message: s.string(),
  /** Where it was thrown, when it is a file of the project: its path, line and column from 1. */
  path: s.optional(s.string()),
  line: s.optional(s.number()),
  column: s.optional(s.number()),
  /** The calls that led there, with their places in the source. */
  stack: s.optional(s.string()),
});
export type RunError = Infer<typeof ErrorSchema>;

const runFields = {
  id: s.string({ description: "The run's id" }),
  file: s.string({ description: "The script, a path in its project" }),
  /** The version of the project's scripts that ran. */
  version: s.string(),
  state: StateSchema,
  /** When it started and ended (ms). */
  started: s.number(),
  ended: s.optional(s.number()),
  /** Who ran it, or turned on the schedule that did. */
  by: s.optional(s.string()),
  /** The agent who ran it for them. */
  agent: s.optional(s.string()),
  /** Whether a schedule ran it. */
  scheduled: s.optional(s.boolean()),
  /** The request it answered ("GET /notes?page=2"). */
  request: s.optional(s.string()),
  error: s.optional(ErrorSchema),
};
const RunSchema = s.object(runFields);
/** A run as a list shows it. */
export type ScriptRun = Infer<typeof RunSchema>;

const LineSchema = s.object({
  at: s.number(),
  /** `act`: what the run did of the platform, a file written or a command run, as the platform
   * noted it. */
  level: s.enum(["debug", "info", "warn", "error", "act"]),
  text: s.string(),
});
export type LogLine = Infer<typeof LineSchema>;

const runDetails = {
  ...runFields,
  /** What it was given and what it answered, as JSON; absent for nothing. */
  input: s.optional(s.string()),
  answer: s.optional(s.string()),
  log: s.array(LineSchema),
  /** How many lines its log had beyond those kept. */
  dropped: Count,
};
const RunDetailsSchema = s.object(runDetails);
/** A run whole: its input, its answer and its log. */
export type ScriptRunDetails = Infer<typeof RunDetailsSchema>;

const ScriptSchema = s.object({
  file: s.string({ description: "A path in the project" }),
  uri: s.string(),
  last: s.optional(RunSchema),
  /** The data file that its name says it makes ("data/weather.json"). */
  makes: s.optional(
    s.object({
      path: s.string({ description: "The data file, a path in the project" }),
      /** When it was made last (ms), and its size; absent for not yet. */
      at: s.optional(s.number()),
      bytes: s.optional(s.number()),
      failed: s.boolean({ description: "Whether the last run failed: the data is the one before" }),
    }),
  ),
});
export type Script = Infer<typeof ScriptSchema>;

const project = s.optional(
  s.string({
    minLength: 1,
    maxLength: 2048,
    description:
      "A project's name or its folder's URI (resource://…); by default the one the caller works in",
  }),
);
const file = s.string({
  minLength: 1,
  maxLength: 1024,
  description:
    'The script, by its path from the project\'s folder: "digest.ts", not "/notes/digest.ts"',
});
const noScript = s.object(
  { file: s.string() },
  {
    description:
      'No script "{file}" in the project: a script is a file with a default export, named by its path from the project\'s folder ("digest.ts"); org.statewalker.scripts/list tells them',
  },
);
const run = s.string({ minLength: 1, maxLength: 100, description: "The run's id" });

/** A project the caller does not see, or that does not exist, or that has no scripts to run. */
const notFound = s.object({ project: s.string() }, { description: 'No project "{project}"' });
const noRun = s.object({ run: s.string() }, { description: 'No run "{run}"' });

const ScheduleSchema = s.object({
  file: s.string(),
  every: s.string(),
  timeZone: s.optional(s.string()),
  /** Whether it runs: never before someone turned it on here. */
  on: s.boolean(),
  /** When it runs next, and when it last ran (ms). */
  next: s.optional(s.number()),
  last: s.optional(s.number()),
  /** Its last run failed, or could not start. */
  failing: s.optional(s.boolean()),
  /** Why it can't run as it is written. */
  problem: s.optional(s.string()),
});
/** When a script runs by itself. */
export type Schedule = Infer<typeof ScheduleSchema>;

/** The scripts of a project, each with its last run, and whether they run on this host. */
export const ListScripts = command("list", {
  title: "Scripts: List",
  description:
    "Lists the scripts of a project, each with its last run, the data file it makes, its schedules and its page.",
  categories: ["Development"],
  tags: ["scripts.read.runs"],
  access: "read",
  ...tools,
  input: { project },
  output: s.object({
    project: s.string({ description: "The project's folder" }),
    name: s.string(),
    host: HostSchema,
    /** The version in use; absent before the first good build. */
    version: s.optional(s.string()),
    /** When it was built (ms). */
    built: s.optional(s.number()),
    scripts: s.array(ScriptSchema),
    schedules: s.array(ScheduleSchema),
    /** The script that answers the project's requests, as its page. */
    page: s.optional(s.string()),
  }),
  errors: { "not-found": notFound },
});

/** Why a script does not start. */
const notStarted = {
  "not-found": notFound,
  "not-built": s.object(
    { project: s.string() },
    { description: 'The scripts of "{project}" are not built yet: see Problems' },
  ),
  "not-used": s.object(
    { project: s.string() },
    { description: 'No version of the scripts of "{project}" is in use yet: put one in use' },
  ),
  "no-script": noScript,
  off: s.object(
    {},
    {
      description:
        "Scripts are off on this server, because here they could read its files and its environment. Its operator turns them on",
    },
  ),
  none: s.object(
    {},
    {
      description:
        "Scripts do not run on this server: it was started on a host that runs none. Whoever runs the server can start it on one that does: CellB, workerd or Cloudflare",
    },
  ),
  locked: s.object(
    { names: s.string(), reason: s.string() },
    { description: "The script needs a secret, {names}, and does not get it: {reason}" },
  ),
};

/** Runs a script with `input`, and waits for its end: as its files are now, so their build is waited
 * for first (30 seconds at most), or the version put in use by hand. While they do not build, the last
 * version that did runs, and the answer says so (`outdated`). */
export const RunScript = command("run", {
  title: "Scripts: Run",
  description:
    "Runs a script of a project with the input given, built first when its files changed, and answers its result, its log and its error.",
  categories: ["Development"],
  tags: ["scripts.run", SENDS_OUT],
  access: "write",
  ...tools,
  input: {
    project,
    file,
    input: s.optional(s.unknown({ description: "What the script is given" })),
  },
  output: s.object({
    ...runDetails,
    outdated: s.optional(
      s.boolean({
        description:
          "true: the files as they are now do not build (see the problems of the project's build) or their build is not done, and the last version that did was run",
      }),
    ),
  }),
  errors: notStarted,
});

/** Runs the script in front of the caller, else the one their Scripts view shows, with no input: built
 * first when its files changed, and shown there. */
export const RunFile = command("run-file", {
  title: "Run Script",
  categories: ["Development"],
  tags: ["scripts.run"],
  access: "write",
  input: {
    uri: s.optional(
      s.string({
        description: "The file; by default the one in front, else the one the Scripts view shows",
      }),
    ),
  },
  output: s.object({ surfaceId: s.string() }),
  errors: {
    ...notStarted,
    "no-file": s.object(
      {},
      { description: "Open a script to run it, or choose one in the Scripts view" },
    ),
  },
});

/** The runs of a project's scripts, or of one, the last first. */
export const ListRuns = command("runs", {
  title: "Scripts: Runs",
  description: "Lists the runs of a project's scripts, the last first.",
  categories: ["Development"],
  tags: ["scripts.read.runs"],
  access: "read",
  ...tools,
  input: {
    project,
    file: s.optional(file),
    limit: s.optional(
      s.integer({ minimum: 1, maximum: MAX_RUNS, description: `At most ${MAX_RUNS} (50)` }),
    ),
  },
  output: s.object({ runs: s.array(RunSchema) }),
  errors: { "not-found": notFound },
});

/** A run with its input, its answer and its log. */
export const ReadRun = command("read-run", {
  title: "Scripts: Read a Run",
  description: "Reads a run of a script: its input, its answer, its log and its error.",
  categories: ["Development"],
  tags: ["scripts.read.runs"],
  access: "read",
  ...tools,
  input: { project, run },
  output: RunDetailsSchema,
  errors: { "not-found": notFound, "no-run": noRun },
});

/** Stops a run; one that has ended stays as it is. */
export const StopRun = command("stop", {
  title: "Scripts: Stop",
  description: "Stops a run of a script.",
  categories: ["Development"],
  tags: ["scripts.run"],
  access: "write",
  ...tools,
  input: { project, run },
  output: RunDetailsSchema,
  errors: { "not-found": notFound, "no-run": noRun },
});

// ---- the versions --------------------------------------------------------------------------------

/** How a good build gets into use: `save`, at once; `hand`, when a command says so. */
const DeploySchema = s.enum(["save", "hand"], {
  description: "save: each good build is in use at once; hand: it waits for a command",
});
export type Deploy = Infer<typeof DeploySchema>;

const VersionSchema = s.object({
  id: s.string(),
  /** When it was built (ms). */
  at: s.number(),
  /** The git commit whose files it was built from, when nothing else was changed. */
  commit: s.optional(s.string()),
  /** Whether it is the one that runs. */
  used: s.boolean(),
});
export type ScriptsVersion = Infer<typeof VersionSchema>;
const noVersion = s.object({ version: s.string() }, { description: 'No version "{version}"' });

/** The last versions of a project's scripts, the newest first. */
export const ListVersions = command("versions", {
  title: "Scripts: Versions",
  description:
    "Lists the last versions of a project's scripts, the newest first, and which one is in use.",
  categories: ["Development"],
  tags: ["scripts.read.runs"],
  access: "read",
  ...tools,
  input: { project },
  output: s.object({ deploy: DeploySchema, versions: s.array(VersionSchema) }),
  errors: { "not-found": notFound },
});

/** Puts a version in use: an earlier one, or the newest when saving does not. What runs finishes
 * on its own. */
export const UseVersion = command("use-version", {
  title: "Scripts: Put a Version in Use",
  description:
    "Puts a version of a project's scripts in use, the newest by default. A run in progress finishes on its own version.",
  categories: ["Development"],
  tags: ["scripts.manage.versions", SENDS_OUT],
  access: "write",
  ...tools,
  input: {
    project,
    version: s.optional(
      s.string({ minLength: 1, maxLength: 100, description: "Its id; by default the newest" }),
    ),
  },
  output: VersionSchema,
  errors: { "not-found": notFound, "no-version": noVersion },
});

const badManifest = s.object(
  {},
  { description: "The project's manifest is damaged: it is to be put right by hand" },
);

/** Says in the project's manifest (`scripts.deploy`) how a new version gets into use; with `save`
 * the newest is in use from now on. */
export const SetDeploy = command("set-deploy", {
  title: "Scripts: Set How Versions Get in Use",
  description:
    "Sets whether each save of a project's scripts is in use at once (save) or waits for a command (hand).",
  categories: ["Development"],
  tags: ["scripts.manage.versions", SENDS_OUT],
  access: "write",
  ...tools,
  input: { project, deploy: DeploySchema },
  output: s.object({ deploy: DeploySchema }),
  errors: {
    "not-found": notFound,
    "bad-manifest": badManifest,
  },
});

// ---- the schedules -------------------------------------------------------------------------------

const noSchedule = s.object({ file: s.string() }, { description: '"{file}" has no schedule' });

/** Gives a script a schedule (in the project's manifest) and turns it on, or turns the one it has
 * on or off. */
export const SetSchedule = command("set-schedule", {
  title: "Scripts: Set a Schedule",
  description:
    'Runs a script by itself every so often ("15 minutes") or by a cron expression in a time zone, or pauses its schedule.',
  categories: ["Development"],
  tags: ["scripts.manage.schedules", ASK_FIRST, SENDS_OUT],
  access: "write",
  ...tools,
  input: {
    project,
    file,
    every: s.optional(
      s.string({
        minLength: 1,
        maxLength: 200,
        description: '"15 minutes", or a cron expression of five fields; by default as it is',
      }),
    ),
    timeZone: s.optional(
      s.string({
        maxLength: 100,
        description: 'Of the cron expression ("Europe/Paris"), else UTC',
      }),
    ),
    on: s.optional(s.boolean({ description: "false: pauses it" })),
  },
  output: ScheduleSchema,
  errors: {
    "not-found": notFound,
    "no-script": noScript,
    "no-schedule": noSchedule,
    "bad-schedule": s.object({ reason: s.string() }, { description: "{reason}" }),
    "bad-manifest": badManifest,
  },
});

/** Takes a script's schedule out of the manifest. */
export const RemoveSchedule = command("remove-schedule", {
  title: "Scripts: Remove a Schedule",
  description: "Removes the schedule of a script: it runs by hand alone.",
  categories: ["Development"],
  tags: ["scripts.manage.schedules"],
  access: "write",
  ...tools,
  input: {
    project,
    file,
    confirm: s.optional(
      s.boolean({
        description: "false: does not ask once more, for an agent whose call was approved already",
      }),
    ),
  },
  output: s.union([
    s.object({ cancelled: s.literal(true, { description: "The person kept it" }) }),
    s.object({}),
  ]),
  errors: {
    "not-found": notFound,
    "no-schedule": noSchedule,
    "bad-manifest": badManifest,
    "nobody-to-ask": s.object(
      {},
      {
        description:
          "Nobody is there to ask: open the application's page, or pass confirm: false once the person agreed",
      },
    ),
  },
});

/** Says in the project's manifest which script answers its requests: its page, which members open in
 * the preview. */
export const SetPage = command("set-page", {
  title: "Scripts: Set the Page",
  description:
    "Makes a script the page of its project: a function from Request to Response that members open in the preview. Or takes that away.",
  categories: ["Development"],
  tags: ["scripts.manage.versions", SENDS_OUT],
  access: "write",
  ...tools,
  input: {
    project,
    file,
    on: s.optional(s.boolean({ description: "false: it answers no more" })),
  },
  output: s.object({ page: s.optional(s.string({ description: "The script that answers now" })) }),
  errors: {
    "not-found": notFound,
    "no-script": noScript,
    "bad-manifest": badManifest,
  },
});

/** The template of a project of scripts: a page, a script with a schedule and the table they share
 * (`NewProject` of `org.statewalker.build`). */
export const NOTES_TEMPLATE = keyOf("scripts");

/** Opens the caller's Scripts view, on a script when `file` is given. */
export const ShowScripts = command("show", {
  title: "Scripts",
  categories: ["Development"],
  tags: ["scripts", "development"],
  access: "read",
  input: { project, file: s.optional(file) },
  output: s.object({ surfaceId: s.string() }),
});

// ---- the variables and the grant -----------------------------------------------------------------

const VariableSchema = s.object({
  name: s.string(),
  /** Kept in the owner's vault: its value is told to nobody. */
  secret: s.boolean(),
  value: s.optional(s.string()),
});
/** A variable of a project's scripts. */
export type Variable = Infer<typeof VariableSchema>;
const name = s.string({
  minLength: 1,
  maxLength: 64,
  pattern: "^[A-Z][A-Z0-9_]*$",
  description: "Capital letters, digits and _ (API_KEY)",
});
/** The vault keeps nothing and gives nothing while it is locked. */
const stillLocked = s.object({ reason: s.string() }, { description: "{reason}" });
const unasked = s.optional(s.boolean({ description: "false: without asking the person" }));
const noVariable = s.object({ name: s.string() }, { description: 'No variable "{name}"' });

export const ListVariables = command("list-variables", {
  title: "Scripts: List Variables",
  description: "Lists the variables of a project's scripts. The value of a secret is not told.",
  categories: ["Development"],
  tags: ["scripts.read.access"],
  access: "read",
  ...tools,
  input: { project },
  output: s.object({ variables: s.array(VariableSchema) }),
  errors: { "not-found": notFound },
});

/** Sets a variable; a secret goes to the owner's vault, so only the owner sets one, on their page. */
export const SetVariable = command("set-variable", {
  title: "Scripts: Set a Variable",
  description:
    "Sets a variable of a project's scripts. A secret is kept in the owner's vault: only the owner sets it.",
  categories: ["Development"],
  tags: ["scripts.manage.access"],
  access: "write",
  input: {
    project,
    name,
    value: s.string({ minLength: 1, maxLength: MAX_VALUE, description: "Its value, a text" }),
    secret: s.optional(s.boolean({ description: "By default as it was, and no secret at first" })),
  },
  output: VariableSchema,
  errors: {
    "not-found": notFound,
    "still-locked": stillLocked,
    "too-many": s.object({}, { description: `A project has at most ${MAX_VARIABLES} variables` }),
  },
});

export const RemoveVariable = command("remove-variable", {
  title: "Scripts: Remove a Variable",
  description: "Removes a variable of a project's scripts; a secret leaves the owner's vault too.",
  categories: ["Development"],
  tags: ["scripts.manage.access"],
  access: "write",
  input: { project, name, confirm: unasked },
  output: s.object({}),
  errors: { "not-found": notFound, "no-variable": noVariable },
});

const GrantSchema = s.object({
  /** The folder of the project where they write: "/" for all of it; absent for none. */
  folder: s.optional(s.string()),
  commands: s.array(s.string()),
  /** They may ask the owner's model; absent for not. */
  ai: s.optional(
    s.object({
      /** The most tokens of a month, read and written, by all of them. */
      tokens: s.integer({ minimum: MIN_TOKENS, maximum: MAX_TOKENS }),
      /** The most of a day for each who opens their page. Absent: a visitor with no account has
       * none, and a member no limit of their own. */
      visitor: s.optional(s.integer({ minimum: 1, maximum: MAX_TOKENS })),
    }),
  ),
});
const OfferedSchema = s.object({ id: s.string(), title: s.string(), access: s.string() });
/** A command that scripts may be granted. */
export type OfferedCommand = Infer<typeof OfferedSchema>;

/** What the scripts of a project may do beyond reading its files. */
export const ReadGrant = command("read-grant", {
  title: "Scripts: Read the Grant",
  description:
    "Tells which folder a project's scripts may write, which commands they may run, whether they may ask the owner's model and how much of it they used, and what can be granted.",
  categories: ["Development"],
  tags: ["scripts.read.access"],
  access: "read",
  ...tools,
  input: { project },
  output: s.object({
    grant: GrantSchema,
    offered: s.array(OfferedSchema),
    ai: s.object({
      asked: s.boolean({ description: "The project's manifest asks for the owner's model" }),
      month: s.string({ description: "The month, in UTC" }),
      used: s.integer({ minimum: 0, description: "The tokens its scripts used in it" }),
    }),
  }),
  errors: { "not-found": notFound },
});

/** Replaces the grant. */
export const SetGrant = command("set-grant", {
  title: "Scripts: Set the Grant",
  description:
    "Lets a project's scripts write in one folder of it, run the commands named and ask the owner's model within a limit, and nothing more.",
  categories: ["Development"],
  tags: ["scripts.manage.access"],
  access: "admin",
  input: {
    project,
    folder: s.optional(
      s.string({
        maxLength: 1024,
        description: 'A folder of the project ("out"), "/" for all of it; absent for none',
      }),
    ),
    commands: s.optional(
      s.array(s.string({ maxLength: 200 }), {
        description: "The ids of commands; none by default",
      }),
    ),
    ai: s.optional(
      s.object(
        {
          tokens: s.integer({
            minimum: MIN_TOKENS,
            maximum: MAX_TOKENS,
            description: "The most tokens of a month, read and written",
          }),
          visitor: s.optional(
            s.integer({
              minimum: 1,
              maximum: MAX_TOKENS,
              description:
                "The most tokens of a day for each who opens their page; without it a visitor with no account gets no answer of the model",
            }),
          ),
        },
        { description: "They may ask the owner's model; not without it" },
      ),
    ),
  },
  output: s.object({ grant: GrantSchema }),
  errors: {
    "not-found": notFound,
    "bad-folder": s.object({ reason: s.string() }, { description: "{reason}" }),
    "not-offered": s.object(
      { command: s.string() },
      { description: 'The command "{command}" can\'t be granted to scripts' },
    ),
  },
});

// ---- the data sources ------------------------------------------------------------------------------

export const SOURCE_KINDS = ["service", "database", "folder"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];
/** A small letter first: no variable has such a name, nor its secret in the vault. */
export const SOURCE_NAME = "^[a-z][A-Za-z0-9_]*$";
const sourceName = s.string({
  minLength: 1,
  maxLength: 64,
  pattern: SOURCE_NAME,
  description: "Letters, digits and _, a small letter first (weather)",
});
/** How a database is asked: `libsql`, libSQL's HTTP (Turso); `d1`, Cloudflare D1's REST API;
 * `postgres`, Neon's SQL over HTTP. */
const PROTOCOLS = ["libsql", "d1", "postgres"] as const;

/** What the name of a source stands for here; its key, if it has one, is in the owner's vault. */
export type Connection =
  | { kind: "service"; url: string; header?: string; writes: boolean; key: boolean }
  | { kind: "database"; protocol: (typeof PROTOCOLS)[number]; url?: string; key: boolean }
  | { kind: "folder"; uri: string; writes: boolean };

const SourceSchema = s.object({
  name: s.string(),
  kind: s.enum(SOURCE_KINDS),
  /** Whether an administrator connected it here; a copied project has none that is. */
  connected: s.boolean(),
  /** What it is connected to, told to administrators alone. */
  to: s.optional(s.json<Connection>({ type: "object" })),
});
/** A data source of a project's scripts. */
export type NamedSource = Infer<typeof SourceSchema>;

export const ListSources = command("list-sources", {
  title: "Scripts: List Data Sources",
  description:
    "Lists the data sources that a project's scripts use by name, with their kinds, and whether each is connected.",
  categories: ["Development"],
  tags: ["scripts.read.access"],
  access: "read",
  ...tools,
  input: { project },
  output: s.object({ sources: s.array(SourceSchema) }),
  errors: { "not-found": notFound },
});

/** Names a source in the project's manifest and connects it here; its key goes to the owner's vault. */
export const SetSource = command("set-source", {
  title: "Scripts: Connect a Data Source",
  description:
    "Gives a project's scripts a web service, a SQL database or a folder of a storage, by a name. A key is kept in the owner's vault.",
  categories: ["Development"],
  tags: ["scripts.manage.access"],
  access: "admin",
  input: {
    project,
    name: sourceName,
    kind: s.enum(SOURCE_KINDS, {
      description: "A web service, a SQL database over HTTP, or a folder of a storage mounted here",
    }),
    address: s.optional(
      s.string({
        maxLength: 2048,
        description:
          "The service's or the database's https:// address (none for Postgres), or the folder's URI (resource://…)",
      }),
    ),
    protocol: s.optional(s.enum(PROTOCOLS, { description: "A database's: libsql by default" })),
    header: s.optional(
      s.string({
        maxLength: 100,
        pattern: "^[A-Za-z0-9-]+$",
        description:
          "The header that has a service's key as it is; by default Authorization: Bearer",
      }),
    ),
    key: s.optional(
      s.string({
        maxLength: MAX_VALUE,
        description:
          "Its key, or a Postgres connection string; by default the one it has, an empty one takes it away",
      }),
    ),
    writes: s.optional(
      s.boolean({
        description:
          "Scripts may send to the service, or write in the folder; by default they read",
      }),
    ),
  },
  output: SourceSchema,
  errors: {
    "not-found": notFound,
    "still-locked": stillLocked,
    "bad-source": s.object({ reason: s.string() }, { description: "{reason}" }),
    "bad-manifest": badManifest,
    "many-sources": s.object(
      {},
      { description: `A project has at most ${MAX_SOURCES} data sources` },
    ),
  },
});

/** Disconnects a source and takes its name out of the project's manifest. */
export const RemoveSource = command("remove-source", {
  title: "Scripts: Remove a Data Source",
  description: "Takes a data source from a project's scripts; its key leaves the owner's vault.",
  categories: ["Development"],
  tags: ["scripts.manage.access"],
  access: "admin",
  input: { project, name: sourceName, confirm: unasked },
  output: s.object({}),
  errors: {
    "not-found": notFound,
    "bad-manifest": badManifest,
    "no-source": s.object({ name: s.string() }, { description: 'No data source "{name}"' }),
  },
});

/** Starts the scheduled runs that wait for a secret; the owner's page may ask for the vault's
 * password. */
export const ResumeRuns = command("resume", {
  title: "Scripts: Run What Waits for a Secret",
  description: "Starts the scheduled runs of a project that wait for a secret of the vault.",
  categories: ["Development"],
  tags: ["scripts.run"],
  access: "write",
  input: { project },
  output: s.object({ runs: s.array(s.string()) }),
  errors: {
    "not-found": notFound,
    "still-locked": stillLocked,
  },
});

/** Opens the caller's view of the variables and the grant. */
export const ShowAccess = command("show-access", {
  title: "Scripts' Variables and Grant",
  categories: ["Development"],
  tags: ["scripts", "development"],
  access: "read",
  input: { project },
  output: s.object({ surfaceId: s.string() }),
});

// ---- the data ------------------------------------------------------------------------------------

const TableSchema = s.object({
  name: s.string(),
  columns: s.array(s.string()),
  rows: Count,
});
export type Table = Infer<typeof TableSchema>;
const BlobSchema = s.object({ key: s.string(), size: Count, at: s.number() });
export type BlobInfo = Infer<typeof BlobSchema>;
const RowsSchema = s.object({
  columns: s.array(s.string()),
  /** Bytes are told by their length. */
  rows: s.array(s.record(s.unknown())),
  /** How many rows there were beyond those answered, `MAX_COUNTED` at most. */
  more: Count,
});
export type Rows = Infer<typeof RowsSchema>;

const statement = s.string({ minLength: 1, maxLength: 100_000, description: "The SQL (SQLite)" });
const values = s.optional(s.array(s.unknown(), { description: "The values of its ?" }));
const key = s.string({ minLength: 1, maxLength: 1024, description: "The blob's key" });

const badSql = s.object({ reason: s.string() }, { description: "The statement failed: {reason}" });

/** What the scripts of a project keep. */
export const ListData = command("list-data", {
  title: "Scripts: List Data",
  description: "Lists the tables and the blobs that a project's scripts keep.",
  categories: ["Development"],
  tags: ["scripts.read.data"],
  access: "read",
  ...tools,
  input: { project },
  output: s.object({ tables: s.array(TableSchema), blobs: s.array(BlobSchema) }),
  errors: { "not-found": notFound },
});

/** Reads the project's database; a statement that writes is refused. */
export const QueryData = command("query-data", {
  title: "Scripts: Query Data",
  description:
    "Runs one SQL statement that reads the database of a project's scripts, and answers its rows.",
  categories: ["Development"],
  tags: ["scripts.read.data"],
  access: "read",
  ...tools,
  input: { project, sql: statement, values },
  output: RowsSchema,
  errors: {
    "not-found": notFound,
    "bad-sql": badSql,
    writes: s.object(
      {},
      { description: "This statement writes: it needs the command that changes the data" },
    ),
  },
});

/** Changes the project's database: several statements are applied whole or not at all. */
export const ChangeData = command("change-data", {
  title: "Scripts: Change Data",
  description:
    "Runs SQL that may change the database of a project's scripts. Several statements are applied whole or not at all.",
  categories: ["Development"],
  tags: ["scripts.write.data"],
  access: "write",
  ...tools,
  input: { project, sql: statement, values },
  output: RowsSchema,
  errors: { "not-found": notFound, "bad-sql": badSql, ...AGENT_ASKED },
});

const noBlob = s.object({ key: s.string() }, { description: 'No blob "{key}"' });

export const ReadBlob = command("read-blob", {
  title: "Scripts: Read a Blob",
  description: "Reads a blob that a project's scripts keep, as base64.",
  categories: ["Development"],
  tags: ["scripts.read.data"],
  access: "read",
  ...tools,
  input: { project, key },
  output: s.object({ name: s.string(), base64: s.string() }),
  errors: { "not-found": notFound, "no-blob": noBlob },
});

export const DeleteBlob = command("delete-blob", {
  title: "Scripts: Delete a Blob",
  description: "Deletes a blob that a project's scripts keep.",
  categories: ["Development"],
  tags: ["scripts.write.data"],
  access: "write",
  ...tools,
  input: { project, key },
  output: s.object({}),
  errors: { "not-found": notFound, "no-blob": noBlob, ...AGENT_ASKED },
});

/** Every table and blob, for good. The runs and the versions stay. */
export const EraseData = command("erase-data", {
  title: "Scripts: Erase All Data",
  description: "Erases every table and blob that a project's scripts keep, for good.",
  categories: ["Development"],
  tags: ["scripts.write.data"],
  access: "write",
  input: { project },
  output: s.object({}),
  errors: { "not-found": notFound },
});

/** Copies what another project's scripts keep: for a copy of a project that goes on with its data. */
export const CopyData = command("copy-data", {
  title: "Scripts: Copy Data From…",
  description:
    "Copies every table and blob that another project's scripts keep to a project whose scripts keep nothing yet.",
  categories: ["Development"],
  tags: ["scripts.write.data"],
  access: "write",
  ...tools,
  input: {
    project,
    from: s.string({
      minLength: 1,
      maxLength: 2048,
      description: "The project to copy from: its name or its folder's URI (resource://…)",
    }),
  },
  output: s.object({ tables: s.array(TableSchema), blobs: s.array(BlobSchema) }),
  errors: {
    "not-found": notFound,
    "has-data": s.object(
      {},
      { description: "The scripts of this project keep data already: erase it first" },
    ),
  },
});

/** Opens the caller's Data view. */
export const ShowData = command("show-data", {
  title: "Scripts' Data",
  categories: ["Development"],
  tags: ["scripts", "development"],
  access: "read",
  input: { project },
  output: s.object({ surfaceId: s.string() }),
});

/** The data of a project's scripts, in an instance of its own. */
export interface ProjectData {
  tables(): Promise<Table[]>;
  blobs(prefix?: string): Promise<BlobInfo[]>;
  query(
    sql: string,
    values: unknown[],
    writes: boolean,
  ): Promise<
    Rows | Failed<"writes", Record<string, never>> | Failed<"bad-sql", { reason: string }>
  >;
  getBlob(key: string): Promise<Uint8Array | null>;
  deleteBlob(key: string): Promise<boolean>;
}

/** A project's scripts as they stand. */
export interface ScriptsState {
  host: ScriptsHost;
  version?: string;
  built?: number;
  files: string[];
  /** A good build waits to be put in use. */
  waits: boolean;
  schedules: Schedule[];
  /** The last run of each file, by its path. */
  last: Record<string, ScriptRun>;
  /** The data files made, by the path of the script that makes each. */
  made: Record<
    string,
    {
      at?: number;
      bytes?: number;
      failed: boolean;
      /** When a file it was made of was changed last by somebody else than a script. */
      moved?: number;
    }
  >;
}

/** One project's scripts, in an instance of their own: their versions and their runs. */
export interface ProjectScripts {
  state(): Promise<ScriptsState>;
  /** Starts a run and answers it as it starts; `wait` for its end. */
  start(
    file: string,
    input: string | undefined,
    limits: Limits,
  ): Promise<
    | ScriptRunDetails
    | Failed<"not-built" | "not-used", Record<string, never>>
    | Failed<"no-script", { file: string }>
    | Failed<"off" | "none", Record<string, never>>
    | Failed<"locked", { names: string; reason: string }>
  >;
  wait(run: string): Promise<ScriptRunDetails | null>;
  runs(file: string | undefined, limit: number): Promise<ScriptRun[]>;
  run(run: string): Promise<ScriptRunDetails | null>;
  stop(run: string): Promise<ScriptRunDetails | null>;
  /** Its last versions, the newest first. */
  versions(): Promise<ScriptsVersion[]>;
  /** Turns the schedule of `file` on, as the caller's, or off. */
  turn(file: string, on: boolean): Promise<Schedule | Failed<"no-schedule", { file: string }>>;
  /** Puts a version in use, the newest by default. */
  use(version?: string): Promise<ScriptsVersion | Failed<"no-version", { version: string }>>;
  variables(): Promise<Variable[]>;
  /** Keeps a variable; a secret without its value, which the vault has. False: there are too many. */
  setVariable(variable: Variable): Promise<boolean>;
  removeVariable(name: string): Promise<void>;
  sources(): Promise<Record<string, Connection>>;
  /** Connects a source, or none any more. False: there are too many. */
  setSource(name: string, to: Connection | undefined): Promise<boolean>;
  grant(): Promise<ScriptGrant>;
  setGrant(grant: ScriptGrant): Promise<void>;
  /** The tokens of the owner's model that its scripts used this month. */
  aiUsed(): Promise<{ month: string; tokens: number }>;
  /** Starts the runs that wait for a secret, waiting for a person to unlock the vault. */
  resume(): Promise<{ runs: string[]; locked?: string }>;
  /** The data file that the script `file` makes: made now where there is none, or an old one; as it
   * is without `limits`. */
  made(file: string, limits: Limits | null): Promise<MadeFile | { refused: string }>;
}

/** Something moved in the scripts of `project`: a version came in use (`version`), a run started,
 * wrote its log or ended. */
export const ScriptsChanged = change<{ project: string; version?: string }>("scripts-changed");

/** The script `file` failed to make its data file, or made it again after it had failed. */
export const MadeMoved = change<{ project: string; file: string }>("made-moved");

/** The data that a script of `project` makes is another one, or would be if it were made again: it was
 * made, a file it is made of changed, or its code. Who shows it asks for it again (`MadeData`). */
export const DataMade = change<{ project: string }>("data-made");

/** Scripts of `project` run by their schedules: the runtime waits for them, which keeps them awake. */
export const ScheduleRan = change<{ project: string; runs: string[] }>("schedule-ran");
/** A schedule that went well fails since `run` (none: it could not start), or goes well again. */
export const ScheduleFailing = change<{
  project: string;
  file: string;
  by?: string;
  run?: string;
  failing: boolean;
}>("schedule-failing");

/** Scheduled runs of `project` wait for a secret, or none does any more. */
export const RunsWait = change<{ project: string; waiting: boolean }>("runs-wait");

/** The Scripts view: a member's (`params.user`), read as that member. */
export const SCRIPTS_PANEL = "ScriptsPanel";
export const SCRIPTS_TYPE = viewObject("scripts").type;
export const SCRIPTS_VIEW_PREFIX = "scripts-";
export const scriptsView = (user: string) =>
  `${SCRIPTS_VIEW_PREFIX}${user ? encodeURIComponent(user) : "-"}`;

/** The Data view: a member's, as the Scripts view. */
export const DATA_PANEL = "ScriptsDataPanel";
export const DATA_TYPE = viewObject("data").type;
export const DATA_VIEW_PREFIX = "scripts-data-";
export const dataView = (user: string) =>
  `${DATA_VIEW_PREFIX}${user ? encodeURIComponent(user) : "-"}`;

/** The view of the variables and the grant: a member's, as the Scripts view. */
export const ACCESS_PANEL = "ScriptsAccessPanel";
export const ACCESS_TYPE = viewObject("access").type;
export const ACCESS_VIEW_PREFIX = "scripts-access-";
export const accessView = (user: string) =>
  `${ACCESS_VIEW_PREFIX}${user ? encodeURIComponent(user) : "-"}`;

/** The fragment's gateway to its server part: the scripts of the project whose folder is `uri`, as
 * the caller. Whether they may is asked before (src/commands.ts). */
export interface ScriptsApi {
  of(uri: string): Promise<ProjectScripts>;
  /** What they keep. */
  data(uri: string): Promise<ProjectData>;
  erase(uri: string): Promise<void>;
  /** Copies what the scripts of the project at `from` keep to those of the one at `to`, which keep
   * nothing. */
  copy(from: string, to: string): Promise<void>;
}
export const Scripts = adapter<ScriptsApi>("scripts");

// ---- the data files that scripts make, for other fragments (statewalker/statewalker-root#1228) ------

/** The data file a script made. */
export interface MadeFile {
  /** When (ms). */
  at: number;
  bytes: Uint8Array;
  /** Its script, or a file it is made of, changed since. */
  old: boolean;
  /** Why the script failed since: this is the data before. */
  failed?: string;
}
export const MadeData = adapter<MadeDataApi>("made-data");

// ---- the scripts of a release, for a fragment that deploys projects (statewalker-root#1164) -------

/** The nature of a project whose scripts came built (`Releases`): they run as any project's, and no
 * build makes them. */
export const BUILT_NATURE = keyOf("built");

/** Scripts as they were built, to run elsewhere. */
export interface ScriptsBundle {
  version: ScriptsVersion & { files: string[] };
  /** Whether it is the version built last; a person may have put an earlier one in use. */
  newest?: boolean;
  code: string;
  map: string;
  /** What the build noted of each script. */
  notes: string;
  /** The scripts whose schedule was on; without it no schedule is turned on. */
  scheduled?: string[];
}

/** A project's scripts as a Worker of their own (statewalker-root#1167). */
export interface StandaloneScripts {
  /** Its modules, which stand side by side. */
  modules: Record<string, string>;
  main: string;
  /** Its configuration, as wrangler's. */
  config: Record<string, unknown>;
  /** The secrets it needs, by name; their values stay in the vault. */
  secrets: string[];
  /** Where the project's files are, among the static files, and all else that only it reads. */
  files: string;
  data: AsyncIterable<{ path: string; bytes: Uint8Array }>;
  /** What works on the platform alone: the commands granted, the sources that are folders, the
   * owner's model where the scripts may ask it. */
  without: { commands: string[]; folders: string[]; ai: boolean };
}

/** The runtime's own work: who uses it checks what its caller may do. */
export interface ReleasesApi {
  /** The version in use of the project at `uri`; undefined for a project with none. */
  take(uri: string): Promise<ScriptsBundle | undefined>;
  /** Puts a bundle in use in the project at `uri`, of `BUILT_NATURE`: its data, variables, grant and
   * runs stay. A schedule it had not is turned on, as `by`'s, where the bundle says so. With no
   * bundle none of its scripts runs any more. */
  put(uri: string, bundle: ScriptsBundle | undefined, by?: string): Promise<void>;
  /** What its page, or a data file its scripts make, answers a visitor who has no account; undefined
   * when no script is for that request. Why one failed is not told: its run says so. */
  answer(uri: string, request: VisitRequest): Promise<VisitAnswer | undefined>;
  /** What the project at `uri` keeps. */
  kept(uri: string): Promise<{
    version?: string;
    tables: number;
    blobs: number;
    variables: number;
    sources: number;
    schedules: number;
  }>;
  /** The project at `uri` to run with no platform (a Worker and its Durable Object); undefined for
   * one with no scripts. `files`: what its scripts read of it,
   * of which those in the folder `output` are its pages. */
  standalone(
    uri: string,
    options: { files: { path: string; size: number }[]; output: string; data: boolean },
  ): Promise<StandaloneScripts | undefined>;
  /** Erases all of it: data, variables, secrets, sources, grant, runs, versions, schedules. */
  erase(uri: string, options?: { caller?: string }): Promise<void>;
}
export const Releases = adapter<ReleasesApi>("releases");
