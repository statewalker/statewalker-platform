// The wiki fragment's public contract (statewalker/statewalker-platform#313; sandclaw's wiki.core
// and wiki-viewer): every top-level folder of a project is a wiki (`<project>/<folder>`), which
// indexes itself when used. Its search is a read for agents and MCP; a section is cited as
// `[[/<path>#<section>]]`, its path relative to the wiki.

import { adapterToken, changeToken, commandToken } from "@statewalker/core.kernel";
import { toStandardJsonSchema as json } from "@valibot/to-json-schema";
import * as v from "valibot";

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

// ---- the schemas (Valibot, plain JSON Schema at run time: ADR fragment-declaration-api)

const WikiId = v.pipe(
  v.string(),
  v.description(
    "A wiki: <project>/<folder> (org.statewalker.wiki/wikis lists them); all when absent",
  ),
);
const Count = v.pipe(v.number(), v.integer(), v.minValue(0));
const WikiSchema = v.object({
  id: v.string(),
  uri: v.string(),
  title: v.string(),
  documents: Count,
  sections: Count,
  indexed: v.optional(v.number()),
});
const CitationSchema = v.object({
  wiki: v.string(),
  uri: v.string(),
  path: v.string(),
  section: v.string(),
  title: v.string(),
  startLine: v.number(),
  endLine: v.number(),
  snippet: v.string(),
  cite: v.string(),
});
const SearchResultSchema = v.object({ ...CitationSchema.entries, score: v.number() });
const ReportSchema = v.object({
  id: v.string(),
  documents: Count,
  added: Count,
  updated: Count,
  removed: Count,
});
const AnswerSchema = v.object({
  question: v.string(),
  text: v.string(),
  citations: v.array(CitationSchema),
  mode: v.picklist(["model", "extractive"]),
  wiki: v.optional(v.string()),
  at: v.number(),
});
const SnapshotInfoSchema = v.object({
  id: v.string(),
  kind: v.picklist(["answer", "report"]),
  title: v.string(),
  at: v.number(),
  count: Count,
});
const SnapshotSchema = v.object({
  id: v.string(),
  kind: v.picklist(["answer", "report"]),
  title: v.string(),
  at: v.number(),
  // as saved: an answer the save took is checked only as far as save-answer checks it
  answers: v.array(
    v.object({ question: v.string(), text: v.string(), citations: v.array(v.unknown()) }),
  ),
});
const SnapshotId = v.pipe(v.string(), v.description("A saved answer's or report's id"));
const Saved = v.object({ id: v.pipe(v.string(), v.description("The snapshot's id")) });

/** The failures a caller can act on. */
const NoWiki = json(v.pipe(v.object({ wiki: v.string() }), v.description('No wiki "{wiki}"')));
const NoSnapshot = json(v.pipe(v.object({ id: v.string() }), v.description('No snapshot "{id}"')));
const NoQuestion = json(v.pipe(v.object({}), v.description("Nothing to ask")));

// ---- the commands

/** The wikis: every top-level folder of every project. */
export const ListWikis = commandToken(`${ID}/wikis`, {
  title: "Wikis",
  access: "read",
  expose: ["agent", "mcp"],
  input: json(v.strictObject({})),
  output: json(v.object({ wikis: v.array(WikiSchema) })),
});
/** The sections that match a query best, in one wiki or all; each wiki indexes itself first. */
export const SearchWiki = commandToken(`${ID}/search`, {
  title: "Search the Wikis",
  access: "read",
  expose: ["agent", "mcp"],
  input: json(
    v.strictObject({
      query: v.pipe(v.string(), v.description("Words to look for")),
      wiki: v.optional(WikiId),
      limit: v.optional(
        v.pipe(v.number(), v.description("At most this many sections (default 10)")),
      ),
    }),
  ),
  output: json(v.object({ results: v.array(SearchResultSchema) })),
  errors: {
    "no-wiki": NoWiki,
    "no-query": json(v.pipe(v.object({}), v.description("Nothing to look for"))),
  },
});
/** Brings a wiki's index (or every one's) up to date with its files; `force` reads every file. */
export const Reindex = commandToken(`${ID}/reindex`, {
  title: "Index the Wikis",
  access: "read",
  input: json(
    v.object({
      wiki: v.optional(WikiId),
      force: v.optional(v.pipe(v.boolean(), v.description("Read every file again"))),
    }),
  ),
  output: json(v.object({ wikis: v.array(ReportSchema) })),
  errors: { "no-wiki": NoWiki },
});

/** Answers a question from the wikis' sections (one wiki, or all). */
export const Ask = commandToken(`${ID}/ask`, {
  title: "Ask the Wikis",
  access: "read",
  expose: ["agent", "mcp"],
  input: json(
    v.strictObject({
      question: v.pipe(v.string(), v.description("The question")),
      wiki: v.optional(WikiId),
    }),
  ),
  output: json(AnswerSchema),
  errors: { "no-wiki": NoWiki, "no-question": NoQuestion },
});
/** Saves an answer as a snapshot. */
export const SaveAnswer = commandToken(`${ID}/save-answer`, {
  title: "Save the Answer",
  input: json(
    v.object({
      answer: v.pipe(v.object({}), v.description("An answer, as org.statewalker.wiki/ask gave it")),
    }),
  ),
  output: json(Saved),
  errors: {
    "not-an-answer": json(v.pipe(v.object({}), v.description("Not an answer"))),
  },
});
/** Asks each question and saves the answers as one report. */
export const RunReport = commandToken(`${ID}/run-report`, {
  title: "Run a Report",
  input: json(
    v.object({
      title: v.optional(v.pipe(v.string(), v.description("The report's title"))),
      questions: v.pipe(v.array(v.string()), v.description("The questions it asks")),
      wiki: v.optional(WikiId),
    }),
  ),
  output: json(Saved),
  errors: {
    "no-wiki": NoWiki,
    "no-questions": json(v.pipe(v.object({}), v.description("A report needs a question"))),
  },
});
/** The saved answers and reports, the newest first. */
export const ListSnapshots = commandToken(`${ID}/snapshots`, {
  title: "Answers and Reports",
  access: "read",
  input: json(v.object({})),
  output: json(v.object({ snapshots: v.array(SnapshotInfoSchema) })),
});
/** A saved answer or report, without the answers that cite what the caller may no longer read. */
export const GetSnapshot = commandToken(`${ID}/snapshot`, {
  title: "Answer or Report",
  access: "read",
  input: json(v.object({ id: SnapshotId })),
  output: json(SnapshotSchema),
  errors: { "no-snapshot": NoSnapshot },
});
/** Deletes a saved answer or report of the caller's. */
export const DeleteSnapshot = commandToken(`${ID}/delete-snapshot`, {
  title: "Delete",
  input: json(v.object({ id: SnapshotId })),
  output: json(v.object({ ok: v.literal(true) })),
  errors: { "no-snapshot": NoSnapshot },
});

/** Opens the wiki viewer. */
export const ShowWiki = commandToken(`${ID}/show`, {
  title: "Wiki",
  access: "read",
  input: json(v.object({})),
  output: json(v.object({ surfaceId: v.string() })),
});

// ---- the adapter, the change and the viewer

/** The wiki's server part as its commands, views and background reach it: the only part of the
 * runtime half that knows it. It acts as its caller; the background re-index acts as the
 * runtime, explicitly. Each member's snapshots are named by `user` (`""`: the runtime's). */
export interface WikiStoreApi {
  /** Which of `uris` the caller may read. */
  visible(uris: string[]): Promise<string[]>;
  saveSnapshot(
    user: string,
    kind: Snapshot["kind"],
    title: string,
    answers: Answer[],
  ): Promise<{ id: string }>;
  snapshots(user: string): Promise<SnapshotInfo[]>;
  /** Undefined for no such snapshot of `user`'s. */
  snapshot(user: string, id: string): Promise<Snapshot | undefined>;
  /** Whether there was one to delete. */
  deleteSnapshot(user: string, id: string): Promise<boolean>;
  /** Starts a re-index job of `params.wikis`, the runtime's own: its id. */
  startReindex(title: string, params: ReindexParams): Promise<string>;
  /** The runtime half's answer to step `step` of job `job`. */
  indexed(
    job: string,
    step: number,
    report: IndexReport | { id: string; error: string },
  ): Promise<void>;
}
export const WikiStore = adapterToken<WikiStoreApi>(`${ID}/store`);

/** A member's saved answers and reports changed: their viewer reloads. */
export const SnapshotsChanged = changeToken<{ user: string }>(`${ID}/snapshots-changed`);

/** The wiki viewer (wiki-viewer's pages in one view): one per member (`params.user`). */
export const WIKI_VIEW_PREFIX = "wiki-";
export const wikiView = (user: string) =>
  `${WIKI_VIEW_PREFIX}${user.toLowerCase().replace(/[^a-z0-9-]+/g, "-")}`;
export const WIKI_TYPE = `${ID}/viewer`;
/** The client half's component, which draws the viewer's whole data model. */
export const WIKI_VIEWER = "WikiViewer";
