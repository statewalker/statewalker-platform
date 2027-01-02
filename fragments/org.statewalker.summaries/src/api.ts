// The public contract of the summaries (statewalker/statewalker-root#1189): what each file, folder
// and collection is about, in a few sentences of the fast model, so that who looks for something
// knows what is there before searching. Off until an owner turns it on for a project: it asks the
// model, which they pay for.

import { declare, type Infer, s } from "@statewalker/core.sdk/schema";
import { NoModel } from "@statewalker/system.agents/api";

export const ID = "org.statewalker.summaries";
const { adapter, change, command, key } = declare(ID);

/** How many entries are told, and the most of them. */
export const LIMIT = 50;
export const MAX_LIMIT = 200;
/** How many letters the summaries of the entries have together, and the most. */
export const SIZE = 12_000;
export const MAX_SIZE = 50_000;

const Count = s.integer({ minimum: 0 });
const Kind = s.enum(["file", "folder", "collection"]);

const EntrySchema = s.object({
  uri: s.string(),
  path: s.string({ description: "Its path in what was asked about" }),
  kind: Kind,
  summary: s.optional(s.string({ description: "What it is about; cut when there are many" })),
  files: s.optional(s.integer({ minimum: 0, description: "How many files a folder holds" })),
});
/** Something a folder or a collection holds. */
export type Entry = Infer<typeof EntrySchema>;

/** What the files are about, as the caller may read them: a summary of a folder or a collection is
 * told only to who may read every file it was made from. */
export const Overview = command("overview", {
  title: "Overview",
  description:
    "Tells what a file, a folder or a collection of documents is about, with a summary of each thing in it. Without an address: of each project. Look here before you search many documents. A model wrote the summaries: never cite them, look in the documents.",
  categories: ["Files"],
  tags: ["summaries.read"],
  keywords: ["summary", "about", "contents", "describe", "documents", "map"],
  access: "read",
  embed: "at-once",
  expose: ["agent", "mcp"],
  input: {
    uri: s.optional(
      s.string({
        description:
          "A file, a folder or a collection's file (resource://…); the projects when absent",
      }),
    ),
    from: s.optional(
      s.integer({ minimum: 0, description: "How many entries to leave out: those read before" }),
    ),
    limit: s.optional(
      s.integer({
        minimum: 1,
        maximum: MAX_LIMIT,
        description: `At most this many entries (1 to ${MAX_LIMIT}, default ${LIMIT})`,
      }),
    ),
    size: s.optional(
      s.integer({
        minimum: 1000,
        maximum: MAX_SIZE,
        description: `The entries' summaries in at most about this many characters together (default ${SIZE})`,
      }),
    ),
  },
  output: s.object({
    uri: s.optional(s.string()),
    state: s.enum(["ready", "making", "off", "none"], {
      description:
        "ready: it has a summary; making: it will have one; off: no summaries are made there; none: it has none (too few files, or nothing to read)",
    }),
    summary: s.optional(s.string()),
    questions: s.optional(
      s.array(s.string(), {
        description: "Of a collection: first questions that its documents answer",
      }),
    ),
    partly: s.optional(s.boolean({ description: "Only parts of the long file were read for it" })),
    entries: s.array(EntrySchema, { description: "What it holds: folders first, then files" }),
    more: s.optional(s.integer({ description: "How many more entries there are" })),
  }),
  errors: {
    "nothing-there": s.object({}, { description: "Nothing there to tell about" }),
  },
});

const ProjectSchema = s.object({
  project: s.string({ description: "Its folder" }),
  name: s.string(),
  on: s.boolean(),
  extensions: s.optional(s.array(s.string())),
  exclude: s.optional(s.array(s.string())),
  files: s.integer({ minimum: 0, description: "The files with text that it takes" }),
  waiting: s.integer({ minimum: 0, description: "Those without a summary yet" }),
  tokens: s.integer({
    minimum: 0,
    description: "About how many tokens the model reads at most to make those",
  }),
  failed: Count,
});
/** A project, and what its summaries are made of. */
export type ProjectSummaries = Infer<typeof ProjectSchema>;

/** Where the summaries stand, and what they would read. */
export const Status = command("status", {
  title: "Summaries: Status",
  categories: ["Files"],
  tags: ["summaries.read"],
  access: "admin",
  input: {},
  output: s.object({
    projects: s.array(ProjectSchema),
    working: s.boolean(),
    stopped: s.optional(s.string({ description: "Why the last work stopped before its end" })),
    model: s.boolean({ description: "Whether the owner chose a model" }),
  }),
});

const Project = s.string({ description: "The project's folder (resource://…)" });
const NoProject = s.object({}, { description: "There is no such project" });

/** Has the summaries of a project made, and kept as its files change. */
export const TurnOn = command("turn-on", {
  title: "Summaries: Turn On",
  categories: ["Files"],
  tags: ["summaries.manage"],
  access: "admin",
  input: {
    project: Project,
    extensions: s.optional(
      s.array(s.string(), { description: 'Only files with these extensions ("md", "pdf")' }),
    ),
    exclude: s.optional(
      s.array(s.string(), { description: "Not the files under these folders of the project" }),
    ),
  },
  output: s.object({ ok: s.literal(true) }),
  errors: { "no-project": NoProject, "no-model": NoModel },
});

/** Makes no more summaries of a project, and drops those there are. */
export const TurnOff = command("turn-off", {
  title: "Summaries: Turn Off",
  categories: ["Files"],
  tags: ["summaries.manage"],
  access: "admin",
  input: { project: Project },
  output: s.object({ ok: s.literal(true) }),
  errors: { "no-project": NoProject },
});

/** Makes what is missing now, those that failed too. */
export const Update = command("update", {
  title: "Summaries: Go On",
  categories: ["Files"],
  tags: ["summaries.run"],
  access: "admin",
  input: {},
  output: s.object({ started: s.boolean() }),
  errors: { "no-model": NoModel },
});

/** Opens the Summaries view. */
export const ShowSummaries = command("show", {
  title: "Summaries",
  categories: ["Files"],
  tags: ["summaries"],
  access: "admin",
  input: {},
  output: s.object({ surfaceId: s.string() }),
});

/** Shows a person what a folder, a file or a collection is about, and each thing in it. */
export const ShowAbout = command("show-about", {
  title: "What the Files Are About",
  description:
    "Shows a list of the folders and files of a project, each with its summary. Without an address: the projects.",
  categories: ["Files"],
  tags: ["summaries", "files"],
  keywords: ["summary", "summaries", "about", "overview", "contents"],
  access: "read",
  input: {
    uri: s.optional(
      s.string({
        description: "A folder, a file or a collection's file; the projects when absent",
      }),
    ),
  },
  output: s.object({ surfaceId: s.string() }),
  errors: {
    "nothing-there": s.object({}, { description: "Nothing there to tell about" }),
  },
});

/** Summaries were made, or a project was turned on or off. */
export const SummariesChanged = change("summaries-changed");

/** The view, one per owner. */
export const SUMMARIES_TYPE = key("summaries");
export const summariesView = (user: string) => `summaries-${encodeURIComponent(user)}`;

/** The list of what the files are about, one per member. */
export const ABOUT_TYPE = key("about");
export const aboutView = (user: string) => `about-${encodeURIComponent(user)}`;

/** Which files of a project are summed up; all that have text when it says nothing. */
export interface Choice {
  extensions?: string[];
  exclude?: string[];
}

/** What is kept of a content, by its key (a fingerprint). */
export interface Kept {
  text: string;
  topics: string[];
  /** Of a collection: what someone may ask of its documents first. */
  questions?: string[];
  /** It is short: `text` is the content itself, and no model was asked. */
  own?: boolean;
  /** Only parts of it were read. */
  partly?: boolean;
  /** The model gave no answer that could be used: asked again when an owner says so. */
  failed?: boolean;
}

/** What the fragment keeps, as the runtime. */
export interface StoreApi {
  /** Those it was ever turned on for; `null`: it is off now. */
  projects(): Promise<[project: string, choice: Choice | null][]>;
  choose(project: string, choice: Choice | null): Promise<null>;
  get(keys: string[]): Promise<(Kept | null)[]>;
  put(kept: [key: string, value: Kept][]): Promise<null>;
  /** Drops all but these. */
  keep(keys: string[]): Promise<null>;
  /** Drops those the model gave no answer for: they are asked again. */
  forgetFailed(): Promise<null>;
  /** How often summaries were put into the chain: its step runs again with each. */
  rev(): Promise<number>;
  bump(): Promise<null>;
  /** The job that works, if any. */
  active(): Promise<string | null>;
  start(title: string, params: MakeParams): Promise<string>;
  /** It ended; `stopped`: before its end, and why. */
  ended(job: string, stopped: string | null): Promise<null>;
  stopped(): Promise<{ why: string; at: number } | null>;
}
/** Internal to the fragment. */
export const Store = adapter<StoreApi>("store");

/** Which of `uris` the caller may read. Internal to the fragment. */
export const Visible = adapter<{ visible(uris: string[]): Promise<string[]> }>("visible");

/** What the job is given: `auto`, a change of files started it. */
export type MakeParams = { auto?: boolean };
