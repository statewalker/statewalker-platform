// The search fragment's public contract (statewalker/statewalker-root#862; ADR
// projects-natures-builders-and-history, decision 12), in the fragment declaration API (ADR
// fragment-declaration-api, statewalker/statewalker-root#1009): full-text search of the projects'
// files, one index per project, fed by the change stream, filtered per caller. Its search is a
// read for views, people, agents and MCP. It imports only core.sdk's declaration and schema API
// (plain JSON Schema), so a build can evaluate it into `api.json`.

import { declare, type Infer, s } from "@statewalker/core.sdk/schema";
import type { SectionPlace } from "@statewalker/system.files/api";

export const ID = "org.statewalker.search";
const { adapter, command, key } = declare(ID);

/** The setting that turns search by meaning on (true by default). */
export const MEANING = "meaning";
/** The setting that turns search by parts of words on (false by default: its index is about five times as
 * large as the texts). */
export const PARTS = "parts";

/** Of a project only, in its manifest's settings: whether it has an index (true by default), the
 * extensions of the only files it takes, and the paths of those it leaves out. */
export const INDEXED = "indexed";
export const ONLY = "extensions";
export const WITHOUT = "exclude";

/** An index's kinds: of the words, always there, of the meaning (vectors), and of the parts of words
 * (n-grams). */
export type IndexKind = "words" | "meaning" | "parts";

/** What a project's index is made of. */
export interface IndexChoice {
  /** Whether the project has an index. */
  on: boolean;
  kinds: IndexKind[];
  /** Only files with these extensions; all when absent. */
  extensions?: string[];
  /** Not the files at or under these paths in the project. */
  exclude?: string[];
}

/** How close texts are in meaning, for other fragments: code that tests every text by itself, where a
 * search answers the best ones. Nothing is kept of them. */
export interface MeaningApi {
  /** Names the model that tells it: another one tells otherwise. Undefined where there is none. */
  model(): Promise<string | undefined>;
  /** Of each of `phrases`, how close the closest part of `text` is (a cosine: an answer to a question is
   * about 0.5, a text on something else under 0.2). */
  closest(phrases: string[], text: string): Promise<number[]>;
}
export const Meaning = adapter<MeaningApi>("meaning");

/** The default and the largest number of results a search answers. */
export const LIMIT = 10;
export const MAX_LIMIT = 100;
/** The fewest and the most characters that the texts of a search's results may be cut to. */
export const MIN_SIZE = 500;
export const MAX_SIZE = 100_000;

/** A section of a document an index holds: what follows a heading, a page, a sheet, or a chunk of
 * a text with no headings (at blank lines). `key` names it in the document: a heading's slug
 * ("vector-index", "" for what is before the first) or "p<n>" for a text chunk. Its place is in
 * lines for a text, else its page, its slide, its second in a recording,
 * or its sheet and rows. */
export interface Block extends SectionPlace {
  key: string;
  title: string;
}

/** A block a search found. */
export interface Hit extends Block {
  /** The document: `resource://…`. */
  uri: string;
  /** The index it is in: its project's folder (`resource://…`). */
  project: string;
  /** Its path in its project ("guide/setup.md"). */
  path: string;
  /** Higher is better, comparable within one search only. */
  score: number;
  /** What found it: the query's words, its meaning, or both; `parts` when its words are only parts
   * of the block's ("phone" in "smartphones"). */
  by: ("words" | "parts" | "meaning")[];
  snippet: string;
  /** The block's text, when the search asked for it (`text: true`), or what `size` leaves of it. */
  text?: string;
  /** It is no section of the document but what a model wrote of all of it: it tells that the
   * document is worth a look, and is never cited. */
  summary?: boolean;
}

/** The default and the largest number of lines a search by pattern answers. */
export const LINES_LIMIT = 50;
export const MAX_LINES = 200;

/** A line of a document that a pattern matches. */
export interface LineFound extends Block {
  uri: string;
  project: string;
  path: string;
  /** Its number in the file, from 1; none where the document has no lines of its own (a PDF, a
   * sheet), whose section then tells the page or the rows. */
  line?: number;
  /** The line, cut around the match when it is long. */
  text: string;
}

/** An index as it stands. */
export interface IndexStatus extends IndexChoice {
  /** Its project's folder. */
  project: string;
  /** The folder asked about, when `folders` names several. */
  folder?: string;
  documents: number;
  blocks: number;
  /** When its files were last compared with it (ms since the epoch), if ever. */
  indexed?: number;
  /** How many of its documents are found by meaning too: all of them once the background work is
   * done. Absent when search by meaning is off, or the application ships no model. */
  meaning?: number;
  /** How many of its documents are found by parts of words too, when that is on. */
  parts?: number;
  /** Its files are read, or put into it, now. */
  working: boolean;
  /** How many files a step failed on: `unread` names them. */
  failed?: number;
  /** How many files it left out, of the kinds that `unread` names. */
  unread?: number;
}

/** Why a file is not in its index, or not in each kind of it: it holds no text, its pages are scanned (or empty), it is too large, it is protected (by a
 * password), its text can't be had (damaged, or the server lacks what reading it needs), or a step failed on it
 * (tried again when the file changes or the application starts). */
export type UnreadReason =
  | "kind"
  | "scanned"
  | "recognizing"
  | "size"
  | "protected"
  | "unreadable"
  | "failed";

/** The files of an index's project it does not hold. */
export interface UnreadFiles {
  /** Its project's folder. */
  project: string;
  /** The folder asked about, when `folders` names several. */
  folder?: string;
  /** The first of them (at most `MAX_UNREAD`), by path in the project. */
  files: { path: string; reason: UnreadReason; error?: string }[];
  /** How many there are. */
  total: number;
  /** The project has more files than a scan lists: neither the index nor this list is whole. */
  partial: boolean;
}
/** The most files listed per project. */
export const MAX_UNREAD = 100;

/** What bringing an index up to date did. */
export interface IndexReport {
  project: string;
  documents: number;
  added: number;
  updated: number;
  removed: number;
}

/** A document's block with its text, as `GetBlock` answers it. */
export type BlockText = Block & {
  uri: string;
  project: string;
  path: string;
  text: string;
  /** It is the summary of the document, not a section of it (`Hit.summary`). */
  summary?: boolean;
};

const Count = s.integer({ minimum: 0 });
const Place = s.optional(Count);
const blockShape = {
  key: s.string(),
  title: s.string(),
  startLine: Place,
  endLine: Place,
  page: Place,
  sheet: s.optional(s.string()),
  startRow: Place,
  endRow: Place,
  slide: Place,
  time: s.optional(s.number({ minimum: 0 })),
};
const HitSchema = s.object({
  ...blockShape,
  uri: s.string(),
  project: s.string(),
  path: s.string(),
  score: s.number(),
  by: s.array(s.enum(["words", "parts", "meaning"])),
  snippet: s.string(),
  text: s.optional(s.string()),
  summary: s.optional(
    s.boolean({
      description:
        "It is not the document's own words but a summary a model wrote of it: look in the document, and cite that",
    }),
  ),
});
const Kind = s.enum(["words", "meaning", "parts"]);
const choiceShape = {
  on: s.boolean(),
  kinds: s.array(Kind),
  extensions: s.optional(s.array(s.string())),
  exclude: s.optional(s.array(s.string())),
};
const IndexStatusSchema = s.object({
  ...choiceShape,
  project: s.string(),
  folder: s.optional(s.string()),
  documents: Count,
  blocks: Count,
  indexed: s.optional(s.number()),
  meaning: s.optional(Count),
  parts: s.optional(Count),
  working: s.boolean(),
  failed: s.optional(Count),
  unread: s.optional(Count),
});
const UnreadFilesSchema = s.object({
  project: s.string(),
  folder: s.optional(s.string()),
  files: s.array(
    s.object({
      path: s.string(),
      reason: s.enum([
        "kind",
        "scanned",
        "recognizing",
        "size",
        "protected",
        "unreadable",
        "failed",
      ]),
      error: s.optional(s.string()),
    }),
  ),
  total: Count,
  partial: s.boolean(),
});
const IndexReportSchema = s.object({
  project: s.string(),
  documents: Count,
  added: Count,
  updated: Count,
  removed: Count,
});
const BlockTextSchema = s.object({
  ...blockShape,
  uri: s.string(),
  project: s.string(),
  path: s.string(),
  text: s.string(),
  summary: s.optional(s.boolean({ description: "A model wrote it: no source to cite" })),
});

const Under = (description: string) => s.optional(s.string({ description }));
const Folders = s.optional(
  s.array(s.string(), { description: "Under each of these folders (instead of `under`)" }),
);

const Limit = (usual: number, maximum: number, what: string) =>
  s.optional(
    s.integer({
      minimum: 1,
      maximum,
      description: `At most this many ${what} (1 to ${maximum}, default ${usual})`,
    }),
  );
const LineSchema = s.object({
  ...blockShape,
  uri: s.string(),
  project: s.string(),
  path: s.string(),
  line: s.optional(s.integer()),
  text: s.string(),
});
const BadPattern = s.object(
  { reason: s.string() },
  { description: "This pattern is not taken: {reason}" },
);

/** A folder the caller may not see, or that no index holds: nothing to them. Its data names no
 * URI: a message naming a resource hidden from the caller is dropped on its way. */
const NothingThere = s.object({}, { description: "Nothing to search there" });

/** The blocks that match a query best, by their words, by parts of words and by their meaning, in
 * every project the caller sees or under one folder.
 * Only what the caller may read is answered; each index is brought up to date first. */
export const Search = command("search", {
  title: "Search",
  description:
    "Searches the text of the files of all projects, or of one folder, by words and by meaning. It tells the file and the place of each result.",
  categories: ["Files"],
  tags: ["search.read"],
  keywords: ["find", "look", "documents", "content", "full-text"],
  access: "read",
  embed: "at-once",
  expose: ["agent", "mcp"],
  input: {
    query: s.string({ pattern: /\S/, description: "Words or a question (not blank)" }),
    under: Under("Only under this folder (resource://<mount>/<path>); everywhere when absent"),
    folders: s.optional(
      s.array(s.string(), {
        description: "Only under these folders, in one order (instead of `under`)",
      }),
    ),
    limit: s.optional(
      s.integer({
        minimum: 1,
        maximum: MAX_LIMIT,
        description: `At most this many results (1 to ${MAX_LIMIT}, default ${LIMIT})`,
      }),
    ),
    extensions: s.optional(
      s.array(s.string(), { description: 'Only files with these extensions ("md", "ts")' }),
    ),
    by: s.optional(
      s.array(Kind, {
        minItems: 1,
        description:
          "Only by these: words, parts (of words), meaning. By all that the projects have when absent",
      }),
    ),
    text: s.optional(s.boolean({ description: "With each block's whole text" })),
    size: s.optional(
      s.integer({
        minimum: MIN_SIZE,
        maximum: MAX_SIZE,
        description: `With the blocks' texts, at most about this many characters together (${MIN_SIZE} to ${MAX_SIZE}): short ones whole, long ones cut around what was found`,
      }),
    ),
    summaries: s.optional(
      s.boolean({
        description:
          "false: only the documents' own words, without the summaries that some projects have",
      }),
    ),
  },
  output: s.object({ results: s.array(HitSchema) }),
  errors: { "nothing-there": NothingThere },
});

/** The documents closest in meaning to a document, one of its sections, or a text: of each its
 * closest section. The document itself is not among them. */
export const FindSimilar = command("find-similar", {
  title: "Find Similar",
  description:
    "Finds the documents closest in meaning to a document, to one of its sections, or to a text you give. It tells the closest section of each.",
  categories: ["Files"],
  tags: ["search.read"],
  keywords: ["related", "like", "alike", "meaning", "neighbours", "vector"],
  access: "read",
  expose: ["agent", "mcp"],
  input: {
    uri: s.optional(s.string({ description: "The document to compare with (resource://…)" })),
    key: s.optional(
      s.string({ description: "Only this section of it, by its key; all of it when absent" }),
    ),
    text: s.optional(
      s.string({ pattern: /\S/, description: "A text to compare with, instead of `uri`" }),
    ),
    under: Under("Only documents under this folder (resource://<mount>/<path>)"),
    limit: Limit(LIMIT, MAX_LIMIT, "documents"),
  },
  output: s.object({ results: s.array(HitSchema, { description: "The closest first" }) }),
  errors: {
    "nothing-there": NothingThere,
    "nothing-to-compare": s.object(
      {},
      { description: "Give a document or a text to compare with, one of the two" },
    ),
    "no-meaning": s.object({}, { description: "Search by meaning is not on there" }),
  },
});

/** The lines that a regular expression matches, in the files that have an index. The index of parts
 * of words, where it is on, tells which files can't match. */
export const SearchPattern = command("search-pattern", {
  title: "Search by Pattern",
  description:
    "Finds the lines of the files that match a regular expression, as grep does, with the file and the number of each line.",
  categories: ["Files"],
  tags: ["search.read"],
  keywords: ["grep", "regexp", "regex", "code", "exact", "line"],
  access: "read",
  expose: ["agent", "mcp"],
  input: {
    pattern: s.string({
      pattern: /\S/,
      description:
        "A regular expression, matched line by line: no groups, one repetition (TODO|FIXME, import .*react)",
    }),
    ignoreCase: s.optional(s.boolean({ description: "Capital and small letters are the same" })),
    under: Under("Only under this folder (resource://<mount>/<path>); everywhere when absent"),
    extensions: s.optional(
      s.array(s.string(), { description: 'Only files with these extensions ("md", "ts")' }),
    ),
    limit: Limit(LINES_LIMIT, MAX_LINES, "lines"),
  },
  output: s.object({
    lines: s.array(LineSchema, { description: "By file, then in the order of the file" }),
    partial: s.boolean({
      description: "Whether there may be more: the limit was reached, or it took too long",
    }),
  }),
  errors: { "nothing-there": NothingThere, "bad-pattern": BadPattern },
});

/** The indexes (those under a folder when given), as the caller sees their projects; counts under
 * the folder only. */
export const Status = command("status", {
  title: "Search Indexes",
  description:
    "Tells how the index of each project stands: whether it is on, its kinds, how many files it holds, whether it is being updated, and how many files failed.",
  categories: ["Files"],
  tags: ["indexes.read"],
  keywords: ["index", "documents", "count"],
  access: "read",
  expose: ["agent", "mcp"],
  input: {
    under: Under("Only under this folder"),
    folders: Folders,
    unread: s.optional(
      s.array(s.string(), {
        description: 'Count the files left out with these extensions too ("pdf", "docx")',
      }),
    ),
  },
  output: s.object({ indexes: s.array(IndexStatusSchema) }),
  errors: { "nothing-there": NothingThere },
});

/** The files the indexes left out when they were last brought up to date, and why, as the caller
 * sees them. Dot folders and
 * `node_modules` are not listed: they hold tools' files, not the project's. */
export const Unread = command("unread", {
  title: "Files Not Read",
  description:
    "Lists the files that the search can't find because their text could not be read, with the reason for each: scanned, protected, too large, damaged, a kind without text, or an index step that failed.",
  categories: ["Files"],
  tags: ["indexes.read"],
  keywords: ["missing", "failed", "skipped", "scanned", "index"],
  access: "read",
  expose: ["agent", "mcp"],
  input: {
    under: Under("Only under this folder"),
    folders: Folders,
    extensions: s.optional(
      s.array(s.string(), { description: 'Only files with these extensions ("pdf", "docx")' }),
    ),
  },
  output: s.object({ indexes: s.array(UnreadFilesSchema) }),
  errors: { "nothing-there": NothingThere },
});

/** Brings the indexes (or those of the files under a folder) up to date with their files. `force`
 * reads every file again: for a person's own token, by whatever client, and not for one narrowed
 * for an agent. With `wait: false` it answers at once, and the
 * work goes on by itself (as a job, when it is long). */
export const Reindex = command("reindex", {
  title: "Index Again",
  description:
    "Brings the indexes up to date with the files of all projects, or of one folder, and tells what was added, updated and removed. Changed files are indexed by themselves: use it when a search misses one. For a large project, don't wait: ask for the status later.",
  categories: ["Files"],
  tags: ["indexes.run"],
  keywords: ["refresh", "update", "rebuild", "sync", "index"],
  access: "read",
  expose: ["agent", "mcp"],
  input: {
    under: Under("Only the indexes of the files under this folder"),
    force: s.optional(
      s.boolean({ description: "Read every file again: long work, refused to an agent's token" }),
    ),
    wait: s.optional(
      s.boolean({
        description: "false: answer at once and go on in the background (default true)",
      }),
    ),
  },
  output: s.object({
    indexes: s.array(IndexReportSchema, { description: "What was done, for each index" }),
    started: s.optional(
      s.array(s.string(), {
        description: "The projects whose indexes are being brought up to date, with `wait: false`",
      }),
    ),
  }),
  errors: { "nothing-there": NothingThere },
});

const ProjectName = s.string({
  description: "The project: its name, or its folder (resource://…)",
});
const Kinds = (description: string) => s.optional(s.array(Kind, { description }));
const Extensions = s.optional(
  s.array(s.string(), {
    description: 'Only files with these extensions ("md", "pdf"); an empty list for all',
  }),
);
const Exclude = s.optional(
  s.array(s.string(), {
    description: "Not the files under these folders of the project; an empty list for none",
  }),
);
/** The caller sees no project of that name. */
const NotAProject = s.object({}, { description: "There is no such project" });
const SeveralProjects = s.object(
  { projects: s.string() },
  { description: "Several projects have this name. Say which one by its folder: {projects}" },
);
const BadManifest = s.object(
  {},
  { description: "The project's manifest is damaged: it is to be put right by hand" },
);
const ChosenSchema = s.object({ project: s.string(), ...choiceShape });

/** Turns a project's index on, of the kinds asked for, and starts to fill it. The choice is kept in
 * the project's manifest. */
export const CreateIndex = command("create-index", {
  title: "Create Index",
  description:
    "Gives a project an index, so that its files are found by a search, and starts to fill it. You choose what it is made of: words, meaning, parts of words, and which files it takes. The status tells when it is ready.",
  categories: ["Files"],
  tags: ["indexes.manage"],
  keywords: ["enable", "add", "vector", "full-text", "n-gram", "embeddings"],
  access: "write",
  expose: ["agent", "mcp"],
  input: {
    project: ProjectName,
    kinds: Kinds(
      "What to find by: words (always), meaning, parts (of words). The application's settings when absent",
    ),
    extensions: Extensions,
    exclude: Exclude,
  },
  output: s.object({ index: ChosenSchema }),
  errors: {
    "not-a-project": NotAProject,
    "several-projects": SeveralProjects,
    "bad-manifest": BadManifest,
  },
});

/** Changes what a project's index is made of: only what differs is made or dropped. */
export const UpdateIndex = command("update-index", {
  title: "Change Index",
  description:
    "Changes what the index of a project is made of: its kinds, and which files it takes. What you leave out stays as it is.",
  categories: ["Files"],
  tags: ["indexes.manage"],
  keywords: ["configure", "vector", "full-text", "n-gram", "exclude", "extensions"],
  access: "write",
  expose: ["agent", "mcp"],
  input: {
    project: ProjectName,
    kinds: Kinds("What to find by, these and no others: words (always), meaning, parts (of words)"),
    extensions: Extensions,
    exclude: Exclude,
  },
  output: s.object({ index: ChosenSchema }),
  errors: {
    "not-a-project": NotAProject,
    "several-projects": SeveralProjects,
    "bad-manifest": BadManifest,
    "no-index": s.object({}, { description: "The project has no index: create it first" }),
  },
});

/** Drops a project's index, or some kinds of it, and leaves it off. */
export const RemoveIndex = command("remove-index", {
  title: "Remove Index",
  description:
    "Deletes the index of a project, or only some kinds of it, and leaves it off: a search finds nothing there any more. The files stay, and the index can be created again.",
  categories: ["Files"],
  tags: ["indexes.manage"],
  keywords: ["delete", "disable", "drop", "clear"],
  access: "write",
  expose: ["agent", "mcp"],
  input: {
    project: ProjectName,
    kinds: Kinds("Only these kinds (meaning, parts); the whole index when absent, or with words"),
    confirm: s.optional(
      s.boolean({
        description: "false: does not ask once more, for an agent whose call was approved already",
      }),
    ),
  },
  output: s.object({ index: ChosenSchema }),
  errors: {
    "not-a-project": NotAProject,
    "several-projects": SeveralProjects,
    "nobody-to-ask": s.object(
      {},
      {
        description:
          "Nobody is there to ask: open the application's page, or pass confirm: false once the person agreed",
      },
    ),
    "bad-manifest": BadManifest,
  },
});

/** A document's block, with its text, as the caller may read it; `key` absent: its first. */
export const GetBlock = command("block", {
  title: "Block",
  description:
    "Reads the whole text of one section of a document that a search found, by the document's address and the section's key.",
  categories: ["Files"],
  tags: ["search.read"],
  keywords: ["read", "section", "page", "passage", "text"],
  access: "read",
  expose: ["agent", "mcp"],
  input: {
    uri: s.string({ description: "The document (resource://…)" }),
    key: s.optional(s.string({ description: "The block's key; its first when absent" })),
  },
  output: s.object({ block: s.optional(BlockTextSchema) }),
});

/** The default and the largest number of commands a search for them answers. */
export const COMMANDS_LIMIT = 10;
export const MAX_COMMANDS = 50;

/** A command as whoever is to call it gets it. */
const FoundCommandSchema = s.object({
  id: s.string(),
  title: s.optional(s.string()),
  description: s.optional(s.string()),
  categories: s.optional(s.array(s.string())),
  tags: s.optional(s.array(s.string())),
  access: s.enum(["read", "write", "admin"], {
    description: "What it does: reads, writes, or administers",
  }),
  input: s.optional(s.unknown({ description: "The JSON Schema of its arguments" })),
  by: s.optional(
    s.array(s.enum(["words", "parts", "meaning", "pattern"]), { description: "What found it" }),
  ),
});
/** A command as a search for commands answers it: what it takes to call it. */
export type CommandFound = Infer<typeof FoundCommandSchema>;

/** Finds the runtime's commands by their titles, ids, descriptions, categories, tags and keywords: by words,
 * by parts of words and by meaning, in one order, and by a regular expression. Only those the caller
 * may ask for: an agent, those exposed to agents. With nothing asked for, the categories alone. */
export const FindCommands = command("find-commands", {
  title: "Find Commands",
  description:
    "Finds the commands of this application that can do something, by words, by meaning, by category or by tag. It gives each one's arguments. With nothing asked for, it lists the categories.",
  categories: ["Assistant"],
  tags: ["commands.read"],
  keywords: ["tools", "actions", "help"],
  access: "read",
  expose: ["agent", "mcp"],
  input: {
    query: s.optional(
      s.string({ pattern: /\S/, maxLength: 1000, description: "What it should do, in some words" }),
    ),
    pattern: s.optional(
      s.string({
        pattern: /\S/,
        description:
          "A regular expression its id, title, labels or description matches, whatever the case: no groups, one repetition (rename|move, git.*branch)",
      }),
    ),
    category: s.optional(s.string({ description: "Only of this category" })),
    tags: s.optional(
      s.array(s.string(), {
        description:
          'Only of one of these groups ("git.write.branches", or "git" for all under it)',
      }),
    ),
    limit: s.optional(
      s.integer({
        minimum: 1,
        maximum: MAX_COMMANDS,
        description: `At most this many (1 to ${MAX_COMMANDS}, default ${COMMANDS_LIMIT})`,
      }),
    ),
  },
  output: s.object({
    commands: s.array(FoundCommandSchema, { description: "The best first" }),
    more: s.optional(s.integer({ description: "How many others match" })),
    categories: s.optional(
      s.array(s.object({ name: s.string(), commands: s.integer(), tags: s.array(s.string()) }), {
        description:
          "The categories, with their tags and how many commands each has, when nothing is asked for",
      }),
    ),
  }),
  errors: {
    "bad-pattern": BadPattern,
  },
});

/** Opens the search view. */
export const ShowSearch = command("show", {
  title: "Search",
  categories: ["Files"],
  tags: ["search", "files"],
  access: "read",
  input: {},
  output: s.object({ surfaceId: s.string() }),
});
/** Opens the panel of the indexes: what each project's is made of, how it stands, and its choices. */
export const ShowIndexes = command("show-indexes", {
  title: "Indexes",
  description:
    "Opens the panel of the search indexes for the person: how each stands, what it is made of, and buttons to change it.",
  categories: ["Files"],
  tags: ["indexes"],
  keywords: ["panel", "open", "manage", "progress"],
  access: "read",
  expose: ["agent"],
  input: {},
  output: s.object({ surfaceId: s.string() }),
});

/** The search view: one per member (`params.user`). */
export const SEARCH_VIEW_PREFIX = "search-";
export const searchView = (user: string) =>
  `${SEARCH_VIEW_PREFIX}${user.toLowerCase().replace(/[^a-z0-9-]+/g, "-")}`;
export const SEARCH_TYPE = key("view");
/** The client half's component, which draws the view's whole data model. */
export const SEARCH_PANEL = "SearchPanel";
/** The panel of the indexes: one per member, drawn whole by its component. */
export const indexesView = (user: string) =>
  `indexes-${user.toLowerCase().replace(/[^a-z0-9-]+/g, "-")}`;
export const INDEXES_TYPE = key("indexes");
export const INDEXES_PANEL = "IndexesPanel";
/** The component that lists what a search found: `result` (`Search`'s output), `labels` (as `HitLabels`
 * names them) and `reader` of its view's data. */
export const SEARCH_HITS = "SearchHits";
/** The component that lists the lines a pattern matches: `args` and `result` (`SearchPattern`'s input
 * and output), `labels` and `reader` of its view's data. */
export const SEARCH_LINES = "SearchLines";

// the hand-written types are the schemas' (other fragments import them)
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const same = <_ extends true>() => {};
same<Same<Infer<typeof HitSchema>, Hit>>();
same<Same<Infer<typeof LineSchema>, LineFound>>();
same<Same<Infer<typeof IndexStatusSchema>, IndexStatus>>();
same<Same<Infer<typeof UnreadFilesSchema>, UnreadFiles>>();
same<Same<Infer<typeof ChosenSchema>, IndexChoice & { project: string }>>();
same<Same<Infer<typeof IndexReportSchema>, IndexReport>>();
same<Same<Infer<typeof BlockTextSchema>, BlockText>>();
