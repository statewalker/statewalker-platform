// The search fragment's public contract (statewalker/statewalker-root#862; ADR
// projects-natures-builders-and-history, decision 12), in the fragment declaration API (ADR
// fragment-declaration-api, statewalker/statewalker-root#1009): full-text search of the projects'
// files, one index per project, fed by the change stream, filtered per caller. Its search is a
// read for views, people, agents and MCP. It imports only the kernel's declaration API and the
// schema library, so a build can evaluate it into `api.json`.

import { commandToken } from "@statewalker/core.kernel";
import { toStandardJsonSchema as json } from "@valibot/to-json-schema";
import * as v from "valibot";

export const ID = "org.statewalker.search";

/** The default and the largest number of results a search answers. */
export const LIMIT = 10;
export const MAX_LIMIT = 100;

/** A block of a document an index holds: a Markdown section (at its headings) or a chunk of text
 * (at blank lines). `key` names it in the document: a heading's slug ("vector-index", "" for a
 * Markdown preamble) or "p<n>" for a text chunk. */
export interface Block {
  key: string;
  title: string;
  /** Its lines in the document, 1-based, inclusive. */
  startLine: number;
  endLine: number;
}

/** A block a search found. */
export interface Hit extends Block {
  /** The document: `resource://…`. */
  uri: string;
  /** The index it is in: its project's folder (`resource://…`). */
  project: string;
  /** Its path in its project ("guide/setup.md"). */
  path: string;
  /** Higher is better (BM25), comparable within one search. */
  score: number;
  snippet: string;
  /** The block's text, when the search asked for it (`text: true`). */
  text?: string;
}

/** An index as it stands. */
export interface IndexStatus {
  /** Its project's folder. */
  project: string;
  documents: number;
  blocks: number;
  /** When its files were last compared with it (ms since the epoch), if ever. */
  indexed?: number;
}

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

const Count = v.pipe(v.number(), v.integer(), v.minValue(0));
const BlockSchema = v.object({
  key: v.string(),
  title: v.string(),
  startLine: Count,
  endLine: Count,
});
const HitSchema = v.object({
  ...BlockSchema.entries,
  uri: v.string(),
  project: v.string(),
  path: v.string(),
  score: v.number(),
  snippet: v.string(),
  text: v.optional(v.string()),
});
const IndexStatusSchema = v.object({
  project: v.string(),
  documents: Count,
  blocks: Count,
  indexed: v.optional(v.number()),
});
const IndexReportSchema = v.object({
  project: v.string(),
  documents: Count,
  added: Count,
  updated: Count,
  removed: Count,
});
const BlockTextSchema = v.object({
  ...BlockSchema.entries,
  uri: v.string(),
  project: v.string(),
  path: v.string(),
  text: v.string(),
});

const Under = (description: string) => v.optional(v.pipe(v.string(), v.description(description)));

/** A folder the caller may not see, or that no index holds: nothing to them. Its data names no
 * URI: a message naming a resource hidden from the caller is dropped on its way. */
const NothingThere = json(v.pipe(v.object({}), v.description("Nothing to search there")));

/** The blocks that match a query best, in every project the caller sees or under one folder.
 * Only what the caller may read is answered; each index is brought up to date first. */
export const Search = commandToken(`${ID}/search`, {
  title: "Search",
  access: "read",
  expose: ["agent", "mcp"],
  input: json(
    v.strictObject({
      query: v.pipe(v.string(), v.regex(/\S/), v.description("Words to look for (not blank)")),
      under: Under("Only under this folder (resource://<mount>/<path>); everywhere when absent"),
      limit: v.optional(
        v.pipe(
          v.number(),
          v.integer(),
          v.minValue(1),
          v.maxValue(MAX_LIMIT),
          v.description(`At most this many results (1 to ${MAX_LIMIT}, default ${LIMIT})`),
        ),
      ),
      extensions: v.optional(
        v.pipe(v.array(v.string()), v.description('Only files with these extensions ("md", "ts")')),
      ),
      text: v.optional(v.pipe(v.boolean(), v.description("With each block's whole text"))),
    }),
  ),
  output: json(v.object({ results: v.array(HitSchema) })),
  errors: { "nothing-there": NothingThere },
});

/** The indexes (those under a folder when given), as the caller sees their projects; counts under
 * the folder only. */
export const Status = commandToken(`${ID}/status`, {
  title: "Search Indexes",
  access: "read",
  expose: ["agent", "mcp"],
  input: json(v.strictObject({ under: Under("Only under this folder") })),
  output: json(v.object({ indexes: v.array(IndexStatusSchema) })),
  errors: { "nothing-there": NothingThere },
});

/** Brings the indexes (or those of the files under a folder) up to date with their files;
 * `force` reads every file again. */
export const Reindex = commandToken(`${ID}/reindex`, {
  title: "Index Again",
  access: "read",
  input: json(
    v.strictObject({
      under: Under("Only the indexes of the files under this folder"),
      force: v.optional(v.pipe(v.boolean(), v.description("Read every file again"))),
    }),
  ),
  output: json(v.object({ indexes: v.array(IndexReportSchema) })),
  errors: { "nothing-there": NothingThere },
});

/** A document's block, with its text, as the caller may read it; `key` absent: its first. */
export const GetBlock = commandToken(`${ID}/block`, {
  title: "Block",
  access: "read",
  input: json(
    v.strictObject({
      uri: v.pipe(v.string(), v.description("The document (resource://…)")),
      key: v.optional(v.pipe(v.string(), v.description("The block's key; its first when absent"))),
    }),
  ),
  output: json(v.object({ block: v.optional(BlockTextSchema) })),
});

/** Opens the search view. */
export const ShowSearch = commandToken(`${ID}/show`, {
  title: "Search",
  access: "read",
  input: json(v.strictObject({})),
  output: json(v.object({ surfaceId: v.string() })),
});

/** The search view: one per member (`params.user`). */
export const SEARCH_VIEW_PREFIX = "search-";
export const searchView = (user: string) =>
  `${SEARCH_VIEW_PREFIX}${user.toLowerCase().replace(/[^a-z0-9-]+/g, "-")}`;
export const SEARCH_TYPE = `${ID}/view`;
/** The client half's component, which draws the view's whole data model. */
export const SEARCH_PANEL = "SearchPanel";

// the hand-written types are the schemas' (other fragments import them)
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const same = <_ extends true>() => {};
same<Same<v.InferOutput<typeof HitSchema>, Hit>>();
same<Same<v.InferOutput<typeof IndexStatusSchema>, IndexStatus>>();
same<Same<v.InferOutput<typeof IndexReportSchema>, IndexReport>>();
same<Same<v.InferOutput<typeof BlockTextSchema>, BlockText>>();
