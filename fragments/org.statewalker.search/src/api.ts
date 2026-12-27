// The search fragment's public contract (statewalker/statewalker-root#862; ADR
// projects-natures-builders-and-history, decision 12), in the fragment declaration API (ADR
// fragment-declaration-api, statewalker/statewalker-root#1009): full-text search of the projects'
// files, one index per project, fed by the change stream, filtered per caller. Its search is a
// read for views, people, agents and MCP. It imports only core.sdk's declaration and schema API
// (plain JSON Schema), so a build can evaluate it into `api.json`.

import { declare, type Infer, s } from "@statewalker/core.sdk/schema";
import type { SectionPlace } from "@statewalker/system.files/api";

export const ID = "org.statewalker.search";
const { command, key } = declare(ID);

/** The setting that turns search by meaning on (true by default). */
export const MEANING = "meaning";
/** The setting that turns search by parts of words on (false by default: its index is about five times as
 * large as the texts). */
export const PARTS = "parts";

/** The default and the largest number of results a search answers. */
export const LIMIT = 10;
export const MAX_LIMIT = 100;

/** A section of a document an index holds: what follows a heading, a page, a sheet, or a chunk of
 * a text with no headings (at blank lines). `key` names it in the document: a heading's slug
 * ("vector-index", "" for what is before the first) or "p<n>" for a text chunk. Its place is in
 * lines for a text, else its page, its slide, or its sheet and rows. */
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
  /** The block's text, when the search asked for it (`text: true`). */
  text?: string;
}

/** An index as it stands. */
export interface IndexStatus {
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
  /** How many files it left out, of the kinds that `unread` names. */
  unread?: number;
}

/** Why a file is not in its index: it holds no text, its pages are scanned (or empty), it is too large, it is protected (by a
 * password), or its text can't be had (damaged, or the server lacks what reading it needs). */
export type UnreadReason = "kind" | "scanned" | "recognizing" | "size" | "protected" | "unreadable";

/** The files of an index's project it does not hold. */
export interface UnreadFiles {
  /** Its project's folder. */
  project: string;
  /** The folder asked about, when `folders` names several. */
  folder?: string;
  /** The first of them (at most `MAX_UNREAD`), by path in the project. */
  files: { path: string; reason: UnreadReason }[];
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
export type BlockText = Block & { uri: string; project: string; path: string; text: string };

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
});
const IndexStatusSchema = s.object({
  project: s.string(),
  folder: s.optional(s.string()),
  documents: Count,
  blocks: Count,
  indexed: s.optional(s.number()),
  meaning: s.optional(Count),
  unread: s.optional(Count),
});
const UnreadFilesSchema = s.object({
  project: s.string(),
  folder: s.optional(s.string()),
  files: s.array(
    s.object({
      path: s.string(),
      reason: s.enum(["kind", "scanned", "recognizing", "size", "protected", "unreadable"]),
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
});

const Under = (description: string) => s.optional(s.string({ description }));
const Folders = s.optional(
  s.array(s.string(), { description: "Under each of these folders (instead of `under`)" }),
);

/** A folder the caller may not see, or that no index holds: nothing to them. Its data names no
 * URI: a message naming a resource hidden from the caller is dropped on its way. */
const NothingThere = s.object({}, { description: "Nothing to search there" });

/** The blocks that match a query best, by their words, by parts of words and by their meaning, in
 * every project the caller sees or under one folder.
 * Only what the caller may read is answered; each index is brought up to date first. */
export const Search = command("search", {
  title: "Search",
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
    text: s.optional(s.boolean({ description: "With each block's whole text" })),
  },
  output: s.object({ results: s.array(HitSchema) }),
  errors: { "nothing-there": NothingThere },
});

/** The indexes (those under a folder when given), as the caller sees their projects; counts under
 * the folder only. */
export const Status = command("status", {
  title: "Search Indexes",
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
  access: "read",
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

/** Brings the indexes (or those of the files under a folder) up to date with their files;
 * `force` reads every file again. */
export const Reindex = command("reindex", {
  title: "Index Again",
  access: "read",
  input: {
    under: Under("Only the indexes of the files under this folder"),
    force: s.optional(s.boolean({ description: "Read every file again" })),
  },
  output: s.object({ indexes: s.array(IndexReportSchema) }),
  errors: { "nothing-there": NothingThere },
});

/** A document's block, with its text, as the caller may read it; `key` absent: its first. */
export const GetBlock = command("block", {
  title: "Block",
  access: "read",
  input: {
    uri: s.string({ description: "The document (resource://…)" }),
    key: s.optional(s.string({ description: "The block's key; its first when absent" })),
  },
  output: s.object({ block: s.optional(BlockTextSchema) }),
});

/** Opens the search view. */
export const ShowSearch = command("show", {
  title: "Search",
  access: "read",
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
/** The component that lists what a search found: `result` (`Search`'s output), `labels` (as `HitLabels`
 * names them) and `reader` of its view's data. */
export const SEARCH_HITS = "SearchHits";

// the hand-written types are the schemas' (other fragments import them)
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const same = <_ extends true>() => {};
same<Same<Infer<typeof HitSchema>, Hit>>();
same<Same<Infer<typeof IndexStatusSchema>, IndexStatus>>();
same<Same<Infer<typeof UnreadFilesSchema>, UnreadFiles>>();
same<Same<Infer<typeof IndexReportSchema>, IndexReport>>();
same<Same<Infer<typeof BlockTextSchema>, BlockText>>();
