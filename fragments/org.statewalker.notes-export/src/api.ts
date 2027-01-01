// The notes-export fragment's public contract (statewalker-root#831, N4), in the fragment
// declaration API (ADR fragment-declaration-api, statewalker/statewalker-root#1012): its id, its
// commands with their title, input, output and errors (in core.sdk's schema API, plain JSON
// Schema as they are), its adapter (the only gateway to its server part), its typed change and its
// view. Every key is `<id>/<local>`, built by `declare(ID)` from the id written once.

import { declare, type Infer, s } from "@statewalker/core.sdk/schema";
import type { Note } from "@statewalker/fragment.notes/api";

export const ID = "org.statewalker.notes-export";
const { command, adapter, change, key } = declare(ID);
/** The version that makes an export, stamped on it (data of the export, not the package's). */
export const VERSION = "0.1.0";

/** The Exports view's object (one per runtime) and its type: the object is "notes-exports", its
 * type `<id>/exports`. */
export const EXPORTS_VIEW = "notes-exports";
export const EXPORTS_TYPE = key("exports");

/** The most notes in a batch of `export-slowly`, and its longest pause between two, in ms. */
export const MAX_BATCH = 100;
export const MAX_DELAY_MS = 60_000;

const NoteSchema = s.object({ id: s.string(), text: s.string(), at: s.number() });
const ExportSchema = s.object({
  id: s.string({ description: "The export's id" }),
  at: s.number({ description: "When it was made (ms)" }),
  version: s.string({ description: "The version that made it" }),
  notes: s.array(NoteSchema, { description: "The notes as they were" }),
});
const Made = s.object({
  id: s.string({ description: "The export's id" }),
  count: s.integer({ minimum: 0, description: "How many notes" }),
  version: s.string({ description: "The version that made it" }),
});

/** An export: the notes as they were, and the version that made it. */
export type Export = Infer<typeof ExportSchema>;

/** What an export job's Workflow ("export") is given: the notes as they were when it started,
 * the batch size, the pause between batches, the version that makes it, and its log's texts in
 * the interface language (`{from}`, `{to}`, `{total}`; `{count}`). */
export interface ExportJobParams {
  notes: Note[];
  batch: number;
  delayMs: number;
  version: string;
  texts?: { batch: string; done: string };
}

/** What an export job answers once complete: the export it made. */
export type ExportJobOutput = Infer<typeof Made>;

/** The exports, for the fragment's commands, its view and the notes view's action: the only
 * part of the runtime half that knows the server part. It acts as its caller. */
export interface ExportsApi {
  /** Every export, oldest first. */
  list(): Promise<Export[]>;
  /** Exports `notes` now, stamped with this version. */
  add(notes: Note[]): Promise<Export>;
  /** Starts an export job of the caller's (the Workflow "export"); its id. */
  exportJob(title: string, params: ExportJobParams): Promise<string>;
}
export const Exports = adapter<ExportsApi>("exports");

/** The exports changed: one made, by a command, the notes view's action or an export job. */
export const ExportsChanged = change<{ id: string }>("changed");

/** Exports the notes now. */
export const ExportNotes = command("export", {
  title: "Export Notes",
  description: "Exports all quick notes to one file now.",
  categories: ["Notes"],
  tags: ["notes.write.export"],
  keywords: ["download", "save"],
  expose: ["agent", "mcp"],
  input: {},
  output: Made,
});
/** Every export, oldest first. */
export const ListExports = command("list", {
  title: "List Exports",
  description: "Lists the exports of notes made so far.",
  categories: ["Notes"],
  tags: ["notes.read"],
  keywords: ["history", "download"],
  access: "read",
  expose: ["agent", "mcp"],
  input: {},
  output: s.object({ exports: s.array(ExportSchema) }),
});
/** Writes an export as a Markdown file of the first project, once, and opens it. */
export const OpenExport = command("open", {
  title: "Open Export",
  categories: ["Notes"],
  tags: ["notes.write.export"],
  input: { id: s.string({ description: "The export's id (from list)" }) },
  output: s.object({ uri: s.string({ description: "The file" }) }),
  errors: {
    "not-found": s.object({ id: s.string() }, { description: 'No export "{id}"' }),
    "no-project": s.object({}, { description: "There is no project to keep the file in" }),
  },
});
/** Opens the Exports view. */
export const ShowExports = command("show", {
  title: "Exports",
  categories: ["Notes"],
  tags: ["notes"],
  access: "read",
  output: s.object({ surfaceId: s.string({ description: "The view's surface" }) }),
});

/** Exports the notes as a job of the caller's (statewalker/statewalker-root#881): the notes as
 * they are now, `batch` at a time (10 by default), each batch a step of the fragment's Workflow
 * with its progress and a log line, `delay_ms` apart (none by default). Answers the job's id at
 * once; system.jobs lists, follows and cancels it. */
export const ExportSlowly = command("export-slowly", {
  title: "Export Notes as a Job",
  description: "Exports all quick notes as a background job.",
  categories: ["Notes"],
  tags: ["notes.write.export"],
  keywords: ["download", "save", "job"],
  expose: ["agent", "mcp"],
  input: {
    batch: s.optional(
      s.integer({
        minimum: 1,
        maximum: MAX_BATCH,
        description: `Notes per batch (1 to ${MAX_BATCH}, 10 by default)`,
      }),
    ),
    delay_ms: s.optional(
      s.integer({
        minimum: 0,
        maximum: MAX_DELAY_MS,
        description: `The pause between two batches, in ms (0 to ${MAX_DELAY_MS}, none by default)`,
      }),
    ),
  },
  output: s.object({ job: s.string({ description: "The job's id" }) }),
});
