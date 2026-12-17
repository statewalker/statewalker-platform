// The notes fragment's public contract: its id, its commands and its view (statewalker-root#831,
// N1: statewalker-platform's old apps/notes demo rebuilt on the platform).

import { adapterToken, commandToken, type JsonSchema } from "@statewalker/core.kernel";

export const ID = "org.statewalker.notes";

/** A note as the fragment's instance keeps it: `at` is when it was added (ms). */
export interface Note {
  id: string;
  text: string;
  at: number;
}

/** The notes, for other fragments (on the workspace). */
export interface NotesApi {
  list(): Promise<Note[]>;
}
export const Notes = adapterToken<NotesApi>(`${ID}/api`);

/** The actions point: any fragment provides `NoteActions` on the workspace, with a `title`
 * (translated by its own messages, `providers.org.statewalker.notes/action`), and the notes view
 * shows a button for each; the button runs it with the notes and shows its message. */
export interface NoteAction {
  run(notes: Note[]): Promise<{ message: string }>;
}
export const NoteActions = adapterToken<NoteAction>(`${ID}/action`);

/** The notes view's object (one per runtime): every connection sees the same list. */
export const NOTES_VIEW = "notes";
export const NOTES_TYPE = `${ID}/notes`;

const object = (properties: Record<string, JsonSchema>, required: string[] = []): JsonSchema => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});
const text: JsonSchema = { type: "string", description: "The note's text" };
const id: JsonSchema = { type: "string", description: "The note's id (from list)" };

/** The notes, in the order they were added. */
export const ListNotes = commandToken<Record<string, never>, { notes: Note[] }>(`${ID}/list`, {
  access: "read",
  expose: ["agent", "mcp"],
  input: object({}),
});
/** Adds a note (its text not empty). */
export const AddNote = commandToken<{ text: string }, Note>(`${ID}/add`, {
  expose: ["agent", "mcp"],
  input: object({ text }, ["text"]),
});
/** Adds a note whose text is asked in a dialog when absent; a notification says so. */
export const NewNote = commandToken<{ text?: string }, Note | { cancelled: true }>(
  `${ID}/new-note`,
);
export const RemoveNote = commandToken<{ id: string }, { id: string }>(`${ID}/remove`, {
  expose: ["agent", "mcp"],
  input: object({ id }, ["id"]),
});
/** A note's text, for the page to copy (and a notification). */
export const CopyNote = commandToken<{ id: string }, { text: string }>(`${ID}/copy`, {
  access: "read",
});
/** Opens the notes view. */
export const ShowNotes = commandToken<Record<string, never>, { surfaceId: string }>(`${ID}/show`, {
  access: "read",
});
