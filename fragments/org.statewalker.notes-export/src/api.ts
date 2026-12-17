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
