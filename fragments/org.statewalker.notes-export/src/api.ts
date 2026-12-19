// The notes-export fragment's public contract (statewalker-root#831, N4).

import { commandToken, type JsonSchema } from "@statewalker/core.kernel";
import type { Note } from "@statewalker/fragment.notes/api";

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

const none: JsonSchema = { type: "object", properties: {}, additionalProperties: false };

/** Exports the notes now. */
export const ExportNotes = commandToken<
  Record<string, never>,
  { id: string; count: number; version: string }
>(`${ID}/export`, { expose: ["agent", "mcp"], input: none });
/** Every export, oldest first. */
export const ListExports = commandToken<Record<string, never>, { exports: Export[] }>(
  `${ID}/list`,
  { access: "read", expose: ["agent", "mcp"], input: none },
);
/** Opens the Exports view. */
export const ShowExports = commandToken<Record<string, never>, { surfaceId: string }>(
  `${ID}/show`,
  { access: "read" },
);

/** The most notes in a batch of `export-slowly`, and its longest pause between two, in ms. */
export const MAX_BATCH = 100;
export const MAX_DELAY_MS = 60_000;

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

/** Exports the notes as a job of the caller's (statewalker/statewalker-root#881): the notes as
 * they are now, `batch` at a time (10 by default), each batch a step of the fragment's Workflow
 * with its progress and a log line, `delay_ms` apart (none by default). Answers the job's id at
 * once; system.jobs lists, follows and cancels it. */
export const ExportSlowly = commandToken<{ batch?: number; delay_ms?: number }, { job: string }>(
  `${ID}/export-slowly`,
  {
    expose: ["agent", "mcp"],
    input: {
      type: "object",
      properties: {
        batch: { type: "number", description: "Notes per batch (1 to 100, 10 by default)" },
        delay_ms: {
          type: "number",
          description: "The pause between two batches, in ms (0 to 60000, none by default)",
        },
      },
      additionalProperties: false,
    },
  },
);
