// The search fragment's public contract (statewalker/statewalker-root#862; ADR
// projects-natures-builders-and-history, decision 12): full-text search of the projects' files,
// one index per project, fed by the change stream, filtered per caller. Its search is a read for
// views, people, agents and MCP.

import { commandToken, type JsonSchema } from "@statewalker/core.kernel";

export const ID = "org.statewalker.search";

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

const object = (properties: Record<string, JsonSchema>, required: string[] = []): JsonSchema => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});

/** The blocks that match a query best, in every project the caller sees or under one folder.
 * Only what the caller may read is answered; each index is brought up to date first. */
export const Search = commandToken<
  {
    query: string;
    /** A folder (or a project's) to search under: `resource://…`; every project when absent. */
    under?: string;
    limit?: number;
    /** Only documents with these extensions ("md", "txt"). */
    extensions?: string[];
    /** With each block's text. */
    text?: boolean;
  },
  { results: Hit[] }
>(`${ID}/search`, {
  access: "read",
  expose: ["agent", "mcp"],
  input: object(
    {
      query: { type: "string", description: "Words to look for" },
      under: {
        type: "string",
        description: "Only under this folder (resource://<mount>/<path>); everywhere when absent",
      },
      limit: { type: "number", description: "At most this many results (default 10)" },
      extensions: {
        type: "array",
        items: { type: "string" },
        description: 'Only files with these extensions ("md", "ts")',
      },
      text: { type: "boolean", description: "With each block's whole text" },
    },
    ["query"],
  ),
});

/** The indexes (those under a folder when given), as the caller sees their projects; counts under
 * the folder only. */
export const Status = commandToken<{ under?: string }, { indexes: IndexStatus[] }>(`${ID}/status`, {
  access: "read",
  expose: ["agent", "mcp"],
  input: object({ under: { type: "string", description: "Only under this folder" } }),
});

/** Brings the indexes (or those of the files under a folder) up to date with their files;
 * `force` reads every file again. */
export const Reindex = commandToken<
  { under?: string; force?: boolean },
  { indexes: IndexReport[] }
>(`${ID}/reindex`, { access: "read" });

/** A document's block, with its text, as the caller may read it; `key` absent: its first. */
export const GetBlock = commandToken<
  { uri: string; key?: string },
  { block?: Block & { uri: string; project: string; path: string; text: string } }
>(`${ID}/block`, { access: "read" });

/** Opens the search view. */
export const ShowSearch = commandToken<Record<string, never>, { surfaceId: string }>(`${ID}/show`, {
  access: "read",
});
/** The search view: one per member (`params.user`). */
export const SEARCH_VIEW_PREFIX = "search-";
export const searchView = (user: string) =>
  `${SEARCH_VIEW_PREFIX}${user.toLowerCase().replace(/[^a-z0-9-]+/g, "-")}`;
export const SEARCH_TYPE = `${ID}/view`;
/** The client half's component, which draws the view's whole data model. */
export const SEARCH_PANEL = "SearchPanel";
