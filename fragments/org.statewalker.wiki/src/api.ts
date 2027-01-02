// The wiki fragment's public contract (statewalker/statewalker-platform#313; sandclaw's wiki.core
// and wiki-viewer): every top-level folder of a project is a wiki (`<project>/<folder>`), which
// indexes itself when used. Its search is a read for agents and MCP; a section is cited as
// `[[/<path>#<section>]]`, its path relative to the wiki.
//
// In the amended fragment declaration API (ADR fragment-declaration-api, amendment of 2026-12-21;
// statewalker/statewalker-root#1021): every key built by `declare(ID)`, the schemas core.sdk's
// builders (plain JSON Schema as they are). It imports only core.sdk's declaration and schema API.

import type { Failed } from "@statewalker/core.sdk";
import { declare, s } from "@statewalker/core.sdk/schema";
import { MAX_SIZE, MIN_SIZE } from "@statewalker/fragment.search/api";
import type { ModelApi } from "@statewalker/system.agents/api";
import type { SectionPlace } from "@statewalker/system.files/api";

export const ID = "org.statewalker.wiki";
const { command, adapter, change, key } = declare(ID);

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
  /** How many of its documents could not be read (scanned, protected, damaged…), as its caller sees
   * them: a search finds nothing of theirs. */
  unread: number;
  /** When it was last indexed (ms since the epoch), if ever. */
  indexed?: number;
}

/** A section a search found, with its place: its lines in a text, else its page, its slide, or its
 * sheet and rows (none in a Word file). */
export interface SearchResult extends SectionPlace {
  wiki: string;
  /** The document: `resource://<project>/<folder>/<path>`. */
  uri: string;
  /** Its path in the wiki. */
  path: string;
  section: string;
  title: string;
  score: number;
  snippet: string;
  /** How an answer cites it: `[[/<path>#<section>]]`; what the command `search` gives is a Markdown
   * link to the section instead, which opens it from a chat or a note too. */
  cite: string;
  /** Its text, or what `size` leaves of it, when the search asked for it. */
  text?: string;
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
export type Citation = Omit<SearchResult, "score" | "text">;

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
  /** How many documents of the wikis asked could not be read, so that it says nothing of them;
   * absent when there is none. */
  unread?: number;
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

// ---- the schemas (core.sdk's builders, plain JSON Schema: ADR fragment-declaration-api)

const WikiId = s.string({
  description:
    "A wiki: <project>/<folder> (org.statewalker.wiki/wikis lists them); all when absent",
});
const Count = s.integer({ minimum: 0 });
const WikiSchema = s.object({
  id: s.string(),
  uri: s.string(),
  title: s.string(),
  documents: Count,
  sections: Count,
  unread: Count,
  indexed: s.optional(s.number()),
});
const CitationShape = {
  wiki: s.string(),
  uri: s.string(),
  path: s.string(),
  section: s.string(),
  title: s.string(),
  startLine: s.optional(s.number()),
  endLine: s.optional(s.number()),
  page: s.optional(s.number()),
  sheet: s.optional(s.string()),
  startRow: s.optional(s.number()),
  endRow: s.optional(s.number()),
  slide: s.optional(s.number()),
  time: s.optional(s.number()),
  snippet: s.string(),
  cite: s.string(),
};
const CitationSchema = s.object(CitationShape);
const SearchResultSchema = s.object({
  ...CitationShape,
  score: s.number(),
  text: s.optional(s.string()),
});
const ReportSchema = s.object({
  id: s.string(),
  documents: Count,
  added: Count,
  updated: Count,
  removed: Count,
});
const AnswerSchema = s.object({
  question: s.string(),
  text: s.string(),
  citations: s.array(CitationSchema),
  mode: s.enum(["model", "extractive"]),
  wiki: s.optional(s.string()),
  collection: s.optional(s.string()),
  unread: s.optional(Count),
  at: s.number(),
});
const SnapshotInfoSchema = s.object({
  id: s.string(),
  kind: s.enum(["answer", "report"]),
  title: s.string(),
  at: s.number(),
  count: Count,
});
const SnapshotSchema = s.object({
  id: s.string(),
  kind: s.enum(["answer", "report"]),
  title: s.string(),
  at: s.number(),
  // as saved: an answer the save took is checked only as far as save-answer checks it
  answers: s.array(
    s.object({ question: s.string(), text: s.string(), citations: s.array(s.unknown()) }),
  ),
});
const SnapshotId = s.string({ description: "A saved answer's or report's id" });
const Saved = s.object({ id: s.string({ description: "The snapshot's id" }) });

/** The failures a caller can act on. */
const NoWiki = s.object({ wiki: s.string() }, { description: 'No wiki "{wiki}"' });
const NoSnapshot = s.object({ id: s.string() }, { description: 'No snapshot "{id}"' });
const NoQuestion = s.object({}, { description: "Nothing to ask" });
// the owner's model gave no answer: its provider refused, or the vault that holds its key is locked
const Unavailable = s.object({ reason: s.string() }, { description: "{reason}" });

// ---- the commands

/** The wikis: every top-level folder of every project. */
export const ListWikis = command("wikis", {
  title: "Wikis",
  description: "Lists the wikis: the folders of documents that can be asked and searched.",
  categories: ["Assistant"],
  tags: ["wikis.read"],
  keywords: ["documents", "knowledge base"],
  access: "read",
  embed: "at-once",
  expose: ["agent", "mcp"],
  input: {},
  output: s.object({ wikis: s.array(WikiSchema) }),
});
/** The sections that match a query best, in one wiki or all; each wiki indexes itself first. */
export const SearchWiki = command("search", {
  title: "Search the Documents",
  description:
    "Finds the sections of the wikis that match some words best, each with its citation.",
  categories: ["Assistant"],
  tags: ["wikis.read"],
  keywords: ["find", "documents", "knowledge", "cite", "source"],
  access: "read",
  embed: "at-once",
  expose: ["agent", "mcp"],
  input: {
    query: s.string({ description: "Words to look for" }),
    wiki: s.optional(WikiId),
    limit: s.optional(s.number({ description: "At most this many sections (default 10)" })),
    size: s.optional(
      s.integer({
        minimum: MIN_SIZE,
        maximum: MAX_SIZE,
        description: `With the sections' texts, at most about this many characters together (${MIN_SIZE} to ${MAX_SIZE}): short ones whole, long ones cut around what was found`,
      }),
    ),
  },
  output: s.object({ results: s.array(SearchResultSchema) }),
  errors: {
    "no-wiki": NoWiki,
    "no-query": s.object({}, { description: "Nothing to look for" }),
  },
});
/** Brings a wiki's index (or every one's) up to date with its files; `force` reads every file. */
export const Reindex = command("reindex", {
  title: "Index the Wikis",
  categories: ["Assistant"],
  tags: ["wikis.run"],
  access: "read",
  input: s.object({
    wiki: s.optional(WikiId),
    force: s.optional(s.boolean({ description: "Read every file again" })),
  }),
  output: s.object({ wikis: s.array(ReportSchema) }),
  errors: { "no-wiki": NoWiki },
});

/** Answers a question from the wikis' sections (one wiki, or all), searching again with other words
 * when the first do not answer it. `steps`: a key its steps are told to (src/steps.ts). */
export const Ask = command("ask", {
  title: "Ask the Wikis",
  description:
    "Answers a question from the documents of the wikis, or of a collection, with citations. Without a model it answers with the passages closest to the question (mode: extractive), which may not answer it, or says that none is close.",
  categories: ["Assistant"],
  tags: ["wikis.read"],
  keywords: ["question", "documents", "knowledge", "answer", "source"],
  access: "read",
  // a model answers: not each time a page is opened
  embed: "once-asked",
  expose: ["agent", "mcp"],
  input: {
    question: s.string({ description: "The question" }),
    wiki: s.optional(WikiId),
    collection: s.optional(
      s.string({
        description:
          "Answers from the documents of a collection instead: its file's URI (org.statewalker.collections/list), of any project",
      }),
    ),
    steps: s.optional(s.string({ description: "Of the wiki viewer: where its steps are told" })),
  },
  output: AnswerSchema,
  errors: {
    "no-wiki": NoWiki,
    "no-collection": s.object(
      { collection: s.string() },
      { description: "No collection {collection}" },
    ),
    "no-question": NoQuestion,
    unavailable: Unavailable,
  },
});
/** Saves an answer as a snapshot. */
export const SaveAnswer = command("save-answer", {
  title: "Save the Answer",
  categories: ["Assistant"],
  tags: ["wikis.write"],
  input: s.object({
    answer: s.object({}, { description: "An answer, as org.statewalker.wiki/ask gave it" }),
  }),
  output: Saved,
  errors: {
    "not-an-answer": s.object({}, { description: "Not an answer" }),
  },
});
/** Asks each question and saves the answers as one report. */
export const RunReport = command("run-report", {
  title: "Run a Report",
  categories: ["Assistant"],
  tags: ["wikis.write"],
  input: s.object({
    title: s.optional(s.string({ description: "The report's title" })),
    questions: s.array(s.string(), { description: "The questions it asks" }),
    wiki: s.optional(WikiId),
  }),
  output: Saved,
  errors: {
    "no-wiki": NoWiki,
    "no-questions": s.object({}, { description: "A report needs a question" }),
    unavailable: Unavailable,
  },
});
/** The saved answers and reports, the newest first. */
export const ListSnapshots = command("snapshots", {
  title: "Answers and Reports",
  categories: ["Assistant"],
  tags: ["wikis.read"],
  access: "read",
  input: s.object({}),
  output: s.object({ snapshots: s.array(SnapshotInfoSchema) }),
});
/** A saved answer or report, without the answers that cite what the caller may no longer read. */
export const GetSnapshot = command("snapshot", {
  title: "Answer or Report",
  categories: ["Assistant"],
  tags: ["wikis.read"],
  access: "read",
  embed: "at-once",
  input: s.object({ id: SnapshotId }),
  output: SnapshotSchema,
  errors: { "no-snapshot": NoSnapshot },
});
/** Deletes a saved answer or report of the caller's. Its notice offers Undo; after a day it is gone. */
export const DeleteSnapshot = command("delete-snapshot", {
  title: "Delete a Saved Answer",
  categories: ["Assistant"],
  tags: ["wikis.write"],
  input: s.object({
    id: SnapshotId,
    confirm: s.optional(s.boolean({ description: "false: without asking the person" })),
  }),
  output: s.union([
    s.object({ ok: s.literal(true) }),
    s.object({ cancelled: s.literal(true, { description: "The person kept it" }) }),
  ]),
  errors: { "no-snapshot": NoSnapshot },
});

/** Brings a deleted answer or report back (the Undo of its notice). */
export const RestoreSnapshot = command("restore-snapshot", {
  title: "Bring a Deleted Answer Back",
  categories: ["Assistant"],
  tags: ["wikis.write"],
  input: s.object({ id: SnapshotId }),
  output: s.object({ ok: s.literal(true) }),
  errors: { "no-snapshot": NoSnapshot },
});

/** Opens the wiki viewer, at a saved answer when one is named. */
export const ShowWiki = command("show", {
  title: "Wiki",
  categories: ["Assistant"],
  tags: ["wikis", "assistant"],
  access: "read",
  input: s.object({ snapshot: s.optional(SnapshotId) }),
  output: s.object({ surfaceId: s.string() }),
  errors: { "no-snapshot": NoSnapshot },
});

// ---- the adapter, the change and the viewer

/** The wiki's server part as its commands and views reach it: the only part of the
 * runtime half that knows it. It acts as its caller. Each member's snapshots are named by `user` (`""`: the runtime's). */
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
  /** `GetSnapshot`'s declared error "no-snapshot", as data, for no such snapshot of `user`'s (an
   * error crossing RPC keeps none of its fields). */
  snapshot(user: string, id: string): Promise<Snapshot | Failed<"no-snapshot", { id: string }>>;
  /** Takes it away; its title, or null when there is none. */
  deleteSnapshot(user: string, id: string): Promise<string | null>;
  /** Brings a deleted one back, within a day; whether it could. */
  restoreSnapshot(user: string, id: string): Promise<boolean>;
}
export const WikiStore = adapter<WikiStoreApi>("store");

/** Answers for another fragment, which chooses the files and the model: what `Ask` does, as the
 * runtime's own work. Who uses it checks what its caller may read. */
export interface AnswersApi {
  /** The answer from the files under `folders` (URIs) that `taken` takes, with the sections it cites;
   * undefined where nothing there matches. It may ask `model` a few times. */
  from(
    question: string,
    files: {
      folders: readonly string[];
      taken(uri: string): boolean;
      model: ModelApi["step"];
    },
  ): Promise<{ text: string; citations: Citation[] } | undefined>;
}
export const Answers = adapter<AnswersApi>("answers");

/** A member's saved answers and reports changed: their viewer reloads. */
export const SnapshotsChanged = change<{ user: string }>("snapshots-changed");

/** The wiki viewer (wiki-viewer's pages in one view): one per member (`params.user`). */
export const WIKI_VIEW_PREFIX = "wiki-";
export const wikiView = (user: string) =>
  `${WIKI_VIEW_PREFIX}${user.toLowerCase().replace(/[^a-z0-9-]+/g, "-")}`;
export const WIKI_TYPE = key("viewer");
/** The client half's component, which draws the viewer's whole data model. */
export const WIKI_VIEWER = "WikiViewer";
/** The component that draws one answer: `result` (`Ask`'s output), `source`, `labels` and `reader` of
 * its view's data. */
export const WIKI_ANSWER = "WikiAnswer";
