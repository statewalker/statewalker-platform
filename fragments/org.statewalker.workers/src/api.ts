// The Workers' public contract (statewalker/statewalker-platform#381): the Worker that a project's
// `wrangler.json` describes, run where the project is edited. The project's preview shows what it
// answers; its Durable Objects keep their data from one build to the next.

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
  categories: ["Worker"],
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
  categories: ["Worker"],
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
  input: { project },
  output: s.object({}),
  errors,
});

export const EraseData = command("erase-data", {
  title: "Worker: Erase the Data of Its Durable Objects…",
  input: {
    project,
    confirm: s.optional(s.boolean({ description: "false: without asking the person" })),
  },
  output: s.object({ erased: s.integer({ description: "How many Durable Objects it erased" }) }),
  errors,
});

/** Opens the caller's view of the Worker of the project they work in. */
export const ShowWorker = command("show", {
  title: "Worker",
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
  clear(): Promise<void>;
  /** Answers how many Durable Objects it erased. */
  erase(): Promise<number>;
  /** The errors of `version`, each place once, the last first. */
  failing(version: string): Promise<LogLine[]>;
}
export interface WorkersApi {
  of(uri: string): Promise<WorkerApi>;
  host(): Promise<Infer<typeof Host>>;
  /** The folders that were at `from` are at `to`, and so are `projects` in them. */
  moved(
    folders: { from: string; to: string }[],
    projects: { from: string; to: string }[],
  ): Promise<void>;
}
/** The fragment's own gateway to its server part. */
export const Workers = adapter<WorkersApi>("workers");
