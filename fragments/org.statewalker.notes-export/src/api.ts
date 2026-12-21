// The notes-export fragment's public contract (statewalker-root#831, N4), in the fragment
// declaration API (ADR fragment-declaration-api, statewalker/statewalker-root#1012): its id, its
// commands with their title, input, output and errors (in Valibot, plain JSON Schema at run
// time), its adapter (the only gateway to its server part), its typed change and its view.

import { adapterToken, changeToken, commandToken } from "@statewalker/core.kernel";
import type { Note } from "@statewalker/fragment.notes/api";
import { toStandardJsonSchema as json } from "@valibot/to-json-schema";
import * as v from "valibot";

export const ID = "org.statewalker.notes-export";
/** The version that makes an export, stamped on it. */
export const VERSION = "0.1.0";

/** An export: the notes as they were, and the version that made it. */
export interface Export {
  id: string;
  at: number;
  version: string;
  notes: Note[];
}

export const EXPORTS_VIEW = "notes-exports";
export const EXPORTS_TYPE = `${ID}/exports`;

/** The most notes in a batch of `export-slowly`, and its longest pause between two, in ms. */
export const MAX_BATCH = 100;
export const MAX_DELAY_MS = 60_000;

const NoteSchema = v.object({ id: v.string(), text: v.string(), at: v.number() });
const ExportSchema = v.object({
  id: v.pipe(v.string(), v.description("The export's id")),
  at: v.pipe(v.number(), v.description("When it was made (ms)")),
  version: v.pipe(v.string(), v.description("The version that made it")),
  notes: v.pipe(v.array(NoteSchema), v.description("The notes as they were")),
});
const Made = v.object({
  id: v.pipe(v.string(), v.description("The export's id")),
  count: v.pipe(v.number(), v.integer(), v.minValue(0), v.description("How many notes")),
  version: v.pipe(v.string(), v.description("The version that made it")),
});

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
export interface ExportJobOutput {
  id: string;
  count: number;
  version: string;
}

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
export const Exports = adapterToken<ExportsApi>(`${ID}/exports`);

/** The exports changed: one made, by a command, the notes view's action or an export job. */
export const ExportsChanged = changeToken<{ id: string }>(`${ID}/changed`);

/** Exports the notes now. */
export const ExportNotes = commandToken(`${ID}/export`, {
  title: "Export Notes",
  expose: ["agent", "mcp"],
  input: json(v.strictObject({})),
  output: json(Made),
});
/** Every export, oldest first. */
export const ListExports = commandToken(`${ID}/list`, {
  title: "List Exports",
  access: "read",
  expose: ["agent", "mcp"],
  input: json(v.strictObject({})),
  output: json(v.object({ exports: v.array(ExportSchema) })),
});
/** Opens the Exports view. */
export const ShowExports = commandToken(`${ID}/show`, {
  title: "Exports",
  access: "read",
  output: json(v.object({ surfaceId: v.pipe(v.string(), v.description("The view's surface")) })),
});

/** Exports the notes as a job of the caller's (statewalker/statewalker-root#881): the notes as
 * they are now, `batch` at a time (10 by default), each batch a step of the fragment's Workflow
 * with its progress and a log line, `delay_ms` apart (none by default). Answers the job's id at
 * once; system.jobs lists, follows and cancels it. */
export const ExportSlowly = commandToken(`${ID}/export-slowly`, {
  title: "Export Notes as a Job",
  expose: ["agent", "mcp"],
  input: json(
    v.strictObject({
      batch: v.optional(
        v.pipe(
          v.number(),
          v.integer(),
          v.minValue(1),
          v.maxValue(MAX_BATCH),
          v.description(`Notes per batch (1 to ${MAX_BATCH}, 10 by default)`),
        ),
      ),
      delay_ms: v.optional(
        v.pipe(
          v.number(),
          v.integer(),
          v.minValue(0),
          v.maxValue(MAX_DELAY_MS),
          v.description(
            `The pause between two batches, in ms (0 to ${MAX_DELAY_MS}, none by default)`,
          ),
        ),
      ),
    }),
  ),
  output: json(v.object({ job: v.pipe(v.string(), v.description("The job's id")) })),
});
