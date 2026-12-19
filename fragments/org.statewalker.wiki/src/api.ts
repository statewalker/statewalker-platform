// The wiki fragment's public contract (statewalker/statewalker-platform#313; sandclaw's wiki.core
// and wiki-viewer): every top-level folder of a project is a wiki (`<project>/<folder>`), which
// indexes itself when used. Its search is a read for agents and MCP; a section is cited as
// `[[/<path>#<section>]]`, its path relative to the wiki.

import { commandToken, type JsonSchema } from "@statewalker/core.kernel";

export const ID = "org.statewalker.wiki";

/** The Workflow that re-indexes wikis in the background, as a job of the runtime's own: started
 * by a change to their pages, one step per wiki (statewalker-platform#323). */
export const REINDEX_FLOW = "reindex";

/** What a re-index job is given: the wikis' folders (`resource://<project>/<folder>`). */
export interface ReindexParams {
  wikis: string[];
}

/** A wiki, as listed. */
export interface Wiki {
  /** `<project>/<folder>`. */
  id: string;
  /** Its folder: `resource://<project>/<folder>`. */
  uri: string;
  title: string;
  /** What its index holds now (0 before its first use). */
  documents: number;
  sections: number;
  /** When it was last indexed (ms since the epoch), if ever. */
  indexed?: number;
}

/** A section a search found. */
export interface SearchResult {
  wiki: string;
  /** The document: `resource://<project>/<folder>/<path>`. */
  uri: string;
  /** Its path in the wiki. */
  path: string;
  section: string;
  title: string;
  /** Its lines in the document, 1-based. */
  startLine: number;
  endLine: number;
  score: number;
  snippet: string;
  /** How an answer cites it: `[[/<path>#<section>]]`. */
  cite: string;
}

/** What indexing a wiki did. */
export interface IndexReport {
  id: string;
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
const wiki = {
  type: "string",
  description:
    "A wiki: <project>/<folder> (org.statewalker.wiki/wikis lists them); all when absent",
} as const;

/** The wikis: every top-level folder of every project. */
export const ListWikis = commandToken<Record<string, never>, { wikis: Wiki[] }>(`${ID}/wikis`, {
  access: "read",
  expose: ["agent", "mcp"],
  input: object({}),
});
/** The sections that match a query best, in one wiki or all; each wiki indexes itself first. */
export const SearchWiki = commandToken<
  { query: string; wiki?: string; limit?: number },
  { results: SearchResult[] }
>(`${ID}/search`, {
  access: "read",
  expose: ["agent", "mcp"],
  input: object(
    {
      query: { type: "string", description: "Words to look for" },
      wiki,
      limit: { type: "number", description: "At most this many sections (default 10)" },
    },
    ["query"],
  ),
});
/** Brings a wiki's index (or every one's) up to date with its files; `force` reads every file. */
export const Reindex = commandToken<{ wiki?: string; force?: boolean }, { wikis: IndexReport[] }>(
  `${ID}/reindex`,
  { access: "read" },
);

/** A section an answer cites. */
export type Citation = Omit<SearchResult, "score">;

/** A question's answer (wiki.core's Answer): its text cites sections as `[[/<path>#<section>]]`;
 * `citations` holds only those that resolve to a section found. `model` when the model provider
 * wrote it, `extractive` when it quotes the sections found (no provider set). */
export interface Answer {
  question: string;
  text: string;
  citations: Citation[];
  mode: "model" | "extractive";
  /** The wiki asked, all when absent. */
  wiki?: string;
  at: number;
}

/** A saved answer or report (wiki.core's snapshots): frozen, never updated by the wikis. */
export interface Snapshot {
  id: string;
  kind: "answer" | "report";
  title: string;
  at: number;
  answers: Answer[];
}
export type SnapshotInfo = Omit<Snapshot, "answers"> & { count: number };

/** Answers a question from the wikis' sections (one wiki, or all). */
export const Ask = commandToken<{ question: string; wiki?: string }, Answer>(`${ID}/ask`, {
  access: "read",
  expose: ["agent", "mcp"],
  input: object({ question: { type: "string", description: "The question" }, wiki }, ["question"]),
});
/** Saves an answer as a snapshot. */
export const SaveAnswer = commandToken<{ answer: Answer }, { id: string }>(`${ID}/save-answer`);
/** Asks each question and saves the answers as one report. */
export const RunReport = commandToken<
  { title: string; questions: string[]; wiki?: string },
  { id: string }
>(`${ID}/run-report`);
/** The saved answers and reports, the newest first. */
export const ListSnapshots = commandToken<Record<string, never>, { snapshots: SnapshotInfo[] }>(
  `${ID}/snapshots`,
  { access: "read" },
);
export const GetSnapshot = commandToken<{ id: string }, Snapshot>(`${ID}/snapshot`, {
  access: "read",
});
export const DeleteSnapshot = commandToken<{ id: string }, { ok: true }>(`${ID}/delete-snapshot`);

/** Opens the wiki viewer. */
export const ShowWiki = commandToken<Record<string, never>, { surfaceId: string }>(`${ID}/show`, {
  access: "read",
});
/** The wiki viewer (wiki-viewer's pages in one view): one per member (`params.user`). */
export const WIKI_VIEW_PREFIX = "wiki-";
export const wikiView = (user: string) =>
  `${WIKI_VIEW_PREFIX}${user.toLowerCase().replace(/[^a-z0-9-]+/g, "-")}`;
export const WIKI_TYPE = `${ID}/viewer`;
/** The client half's component, which draws the viewer's whole data model. */
export const WIKI_VIEWER = "WikiViewer";
