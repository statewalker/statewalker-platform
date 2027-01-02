// The Workers' public contract (statewalker/statewalker-platform#381): the Worker that a project's
// `wrangler.json` describes, run where the project is edited. The project's preview shows what it
// answers; its Durable Objects keep their data from one build to the next.

import type { VisitAnswer, VisitRequest } from "@statewalker/core.sdk";
import { declare, type Infer, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.workers";
const { adapter, change, command, key } = declare(ID);

/** How long the Worker may take to answer, and a Durable Object's alarm to run (ms). */
export const MAX_TIME = 60_000;
/** The lines kept of a project's log. */
export const KEPT_LINES = 1000;
/** The longest line, in characters. */
export const MAX_LINE = 10_000;
/** The longest request or answer, in bytes. */
export const MAX_BODY = 25_000_000;
/** How many requests of visitors it answers at a time; the next are turned away. */
export const MAX_VISITS = 100;
/** The longest value of a variable, in characters. */
export const MAX_VALUE = 10_000;

/** Where Workers run on this host: `off` until its operator allows them, `none` where it can't. */
const Host = s.enum(["on", "off", "none"]);

const LineSchema = s.object({
  /** Grows from one line to the next. */
  n: s.number(),
  /** ms */
  at: s.number(),
  level: s.enum(["request", "debug", "info", "warn", "error"]),
  text: s.string(),
  object: s.optional(s.string({ description: "The Durable Object it is from" })),
  path: s.optional(s.string({ description: "The file it is from, a path in the project" })),
  line: s.optional(s.number()),
  stack: s.optional(s.string()),
});
export type LogLine = Infer<typeof LineSchema>;

const ObjectSchema = s.object({
  class: s.string(),
  id: s.string(),
  name: s.optional(s.string({ description: "The name its id was made from" })),
  alarm: s.optional(s.number({ description: "When its alarm comes (ms)" })),
});
export type ObjectInfo = Infer<typeof ObjectSchema>;

const VariableSchema = s.object({
  name: s.string(),
  /** Its value is in the owner's vault, and shown to nobody. */
  secret: s.boolean(),
  value: s.optional(s.string()),
});
export type Variable = Infer<typeof VariableSchema>;

/** Why a project's Worker does not run. */
const Why = s.enum(["host-off", "host-none", "bad-config", "not-built"]);
export type WhyNot = Infer<typeof Why>;

const StateSchema = s.object({
  project: s.string({ description: "The project's folder URI" }),
  main: s.optional(s.string({ description: "The Worker's module, a path in the project" })),
  /** The version that answers now: the build with its settings. */
  version: s.optional(s.string()),
  why: s.optional(Why),
  /** The same in words. */
  problem: s.optional(s.string({ description: "Why it does not run" })),
  missing: s.array(s.string(), { description: "What its settings ask for that is not here" }),
  host: Host,
  variables: s.array(VariableSchema, {
    description: "Those set here, which come before the settings' own",
  }),
  unset: s.array(s.string(), {
    description:
      "The variables and secrets that the project had when it was deployed, and that are not set here",
  }),
  objects: s.array(ObjectSchema, { description: "The Durable Objects that were used" }),
});
export type WorkerState = Infer<typeof StateSchema>;

const project = s.optional(
  s.string({ description: "A project's name or its folder's URI; by default the one you work in" }),
);
const notFound = s.object(
  { project: s.string() },
  { description: 'No project "{project}" with a Worker' },
);
const errors = { "not-found": notFound };

export const ReadWorker = command("state", {
  title: "Worker: State",
  description:
    "Tells whether a project's Worker runs, what its wrangler.json asks for that is not here, and which Durable Objects it used.",
  categories: ["Development"],
  tags: ["workers.read"],
  access: "read",
  expose: ["agent", "mcp"],
  input: { project },
  output: StateSchema,
  errors,
});

export const ReadLog = command("log", {
  title: "Worker: Read the Log",
  description:
    "Reads what a project's Worker and its Durable Objects answered, wrote to the console and threw, with the place in the source.",
  categories: ["Development"],
  tags: ["workers.read"],
  access: "read",
  expose: ["agent", "mcp"],
  input: {
    project,
    after: s.optional(s.number({ description: "Only the lines after this one (its n)" })),
    limit: s.optional(
      s.integer({
        minimum: 1,
        maximum: KEPT_LINES,
        description: "The last so many; 100 by default",
      }),
    ),
  },
  output: s.object({ lines: s.array(LineSchema, { description: "The oldest first" }) }),
  errors,
});

export const ClearLog = command("clear-log", {
  title: "Worker: Clear the Log",
  categories: ["Development"],
  tags: ["workers.write"],
  input: {
    project,
    confirm: s.optional(s.boolean({ description: "false: without asking the person" })),
  },
  output: s.object({}),
  errors,
});

/** Shows again what the last `ClearLog` took away, for a day: its Undo. */
export const RestoreLog = command("restore-log", {
  title: "Worker: Bring the Cleared Log Back",
  categories: ["Development"],
  tags: ["workers.write"],
  access: "write",
  input: { project },
  output: s.object({}),
  errors,
});

export const EraseData = command("erase-data", {
  title: "Worker: Erase the Data of Its Durable Objects…",
  categories: ["Development"],
  tags: ["workers.write"],
  input: {
    project,
    confirm: s.optional(s.boolean({ description: "false: without asking the person" })),
  },
  output: s.object({ erased: s.integer({ description: "How many Durable Objects it erased" }) }),
  errors,
});

const variableName = s.string({
  pattern: "^[A-Za-z_][A-Za-z0-9_]{0,63}$",
  description: "As the Worker reads it from env: letters, digits and _",
});

/** Sets a variable of a project's Worker, or of a deployment's, which has none of the project's
 * secrets. */
export const SetVariable = command("set-variable", {
  title: "Worker: Set a Variable or Secret…",
  description:
    "Sets a variable of a project's Worker, beside those of its wrangler.json. A secret is kept in the owner's vault: only the owner sets it.",
  categories: ["Development"],
  tags: ["workers.manage"],
  input: {
    project,
    name: s.optional(variableName),
    value: s.optional(
      s.string({ minLength: 1, maxLength: MAX_VALUE, description: "Asked for when absent" }),
    ),
    secret: s.optional(s.boolean({ description: "By default as it was, and a secret at first" })),
  },
  output: s.object({ set: s.boolean({ description: "false when the person cancelled" }) }),
  errors: {
    ...errors,
    "bad-name": s.object(
      { name: s.string() },
      { description: '"{name}" is no name of a variable: use letters, digits and _' },
    ),
    "still-locked": s.object(
      { reason: s.string() },
      { description: "The vault did not take it: {reason}" },
    ),
  },
});

export const RemoveVariable = command("remove-variable", {
  title: "Worker: Remove a Variable",
  categories: ["Development"],
  tags: ["workers.manage"],
  input: {
    project,
    name: variableName,
    confirm: s.optional(s.boolean({ description: "false: without asking the person" })),
  },
  output: s.object({ removed: s.boolean({ description: "false when there was none, or kept" }) }),
  errors,
});

/** Opens the caller's view of the Worker of the project they work in. */
export const ShowWorker = command("show", {
  title: "Worker",
  categories: ["Development"],
  tags: ["workers", "development"],
  access: "read",
  input: { project },
  output: s.object({ surfaceId: s.string({ description: "The view's id" }) }),
});

/** Something moved in a project's Worker: a version, a line of its log, a Durable Object. */
export const WorkerChanged = change<{ project: string }>("changed");

export const WORKER_TYPE = key("worker");
/** A member's view. */
export const workerView = (user: string) => `worker-${user ? encodeURIComponent(user) : "-"}`;

/** What the runtime reads of a project's instance, and has it do. */
export interface WorkerApi {
  objects(): Promise<ObjectInfo[]>;
  log(after: number, limit: number): Promise<LogLine[]>;
  /** Shows none of the lines so far; `unclear` shows them again, within a day. */
  clear(): Promise<void>;
  unclear(): Promise<void>;
  /** Answers how many Durable Objects it erased. */
  erase(): Promise<number>;
  /** The errors of `version`, each place once, the last first. */
  failing(version: string): Promise<LogLine[]>;
  variables(): Promise<Variable[]>;
  setVariable(variable: Variable): Promise<void>;
  /** Whether it was there. */
  removeVariable(name: string): Promise<boolean>;
  /** Puts `version` of the Worker of `project` in use now, for its alarms; "" for none any more. */
  use(project: string, version: string): Promise<void>;
  /** What `version` of the Worker of `project` answers a visitor who has no account. */
  visit(project: string, version: string, request: VisitRequest): Promise<VisitAnswer>;
}
export interface WorkersApi {
  of(uri: string): Promise<WorkerApi>;
  /** The key of the project's instance: it stays when the project's folder moves. */
  key(uri: string): Promise<string>;
  /** Erases all that is kept of the project. */
  forget(uri: string): Promise<void>;
  host(): Promise<Infer<typeof Host>>;
  /** The folders that were at `from` are at `to`, and so are `projects` in them. */
  moved(
    folders: { from: string; to: string }[],
    projects: { from: string; to: string }[],
  ): Promise<void>;
}
/** The fragment's own gateway to its server part. */
export const Workers = adapter<WorkersApi>("workers");

// ---- the Worker of a release, for a fragment that deploys projects (statewalker-root#1177) --------

/** What a release holds of its project's Worker. */
export interface WorkerRelease {
  /** The files of the project that are not to be among those of the release: the bundle, which the
   * build puts among the pages. */
  leave: string[];
  /** The files to put in it, by their path. */
  files: Record<string, string>;
}

/** A Worker to run with no platform. */
export interface StandaloneWorker {
  code: string;
  map: string;
  /** Its configuration, as wrangler's, without `main` and the folder of the static files. */
  config: Record<string, unknown>;
  /** The folder of its static files, a path in the project. */
  assets?: string;
  /** The secrets it needs, by name. */
  secrets: string[];
}

/** The runtime's own work: who uses it checks what its caller may do. */
export interface WorkerReleasesApi {
  /** Whether the project at `uri` has a Worker. */
  has(uri: string): Promise<boolean>;
  /** The Worker of the project at `uri` as it is built now; undefined for a project with none, null
   * for one that can't run: Problems says why. */
  take(uri: string): Promise<WorkerRelease | undefined | null>;
  /** The release whose files are at `uri` is in use from now on; its data stays. */
  put(uri: string): Promise<void>;
  /** What the project at `uri` answers a visitor who has no account; undefined for a project with no
   * Worker. Why it failed is not told: its log says so. */
  answer(uri: string, request: VisitRequest): Promise<VisitAnswer | undefined>;
  /** The variables and secrets, by name, that the project had when the release at `uri` was made and
   * that are not set there. */
  unset(uri: string): Promise<string[]>;
  /** What the project at `uri` keeps. */
  kept(uri: string): Promise<{ objects: number; variables: number }>;
  /** Undefined for a project with no Worker. */
  standalone(uri: string): Promise<StandaloneWorker | undefined>;
  /** Erases all of it: the Durable Objects, the variables, the secrets, the log. */
  erase(uri: string, options?: { caller?: string }): Promise<void>;
}
export const WorkerReleases = adapter<WorkerReleasesApi>("releases");
