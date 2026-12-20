// The notes fragment's public contract, in the declaration API (ADR fragment-declaration-api,
// statewalker/statewalker-root#961): its id, its commands with their input, output and errors (in
// Valibot), its adapter (the only gateway to its server part), its actions point, its change and
// its view.

import { adapterToken } from "@statewalker/core.kernel";
import { toStandardJsonSchema as json } from "@valibot/to-json-schema";
import * as v from "valibot";
import { changeToken, commandToken } from "../../../shim/index.ts";

export const ID = "org.statewalker.notes";

const NoteSchema = v.object({
  id: v.string(),
  text: v.string(),
  at: v.pipe(v.number(), v.description("When it was added (ms)")),
});
/** A note as the fragment's server part keeps it. */
export type Note = v.InferOutput<typeof NoteSchema>;

const Text = v.pipe(v.string(), v.regex(/\S/), v.description("The note's text (not empty)"));
const Id = v.pipe(v.string(), v.description("The note's id (from list)"));
const NotFound = json(v.pipe(v.object({ id: v.string() }), v.description('No note "{id}"')));

/** The notes, for this fragment's commands and views and for other fragments (on the workspace). */
export interface NotesApi {
  list(): Promise<Note[]>;
  add(text: string): Promise<Note>;
  /** Removes a note; undefined when there is none with that id. */
  remove(id: string): Promise<Note | undefined>;
}
export const Notes = adapterToken<NotesApi>(`${ID}/api`);

/** The actions point: any fragment provides `NoteActions` on the workspace, with a `title`
 * (translated by its own messages, `providers.org.statewalker.notes/action`), and the notes view
 * shows a button for each; the button runs it with the notes and shows its message. */
export interface NoteAction {
  run(notes: Note[]): Promise<{ message: string }>;
}
export const NoteActions = adapterToken<NoteAction>(`${ID}/action`);

/** The notes changed: one added or removed. */
export const NotesChanged = changeToken<{ added?: string; removed?: string }>(`${ID}/changed`);

/** The notes view's object (one per runtime): every connection sees the same list. */
export const NOTES_VIEW = "notes";
export const NOTES_TYPE = `${ID}/notes`;

/** The notes, in the order they were added. */
export const ListNotes = commandToken(`${ID}/list`, {
  access: "read",
  expose: ["agent", "mcp"],
  input: json(v.strictObject({})),
  output: json(v.object({ notes: v.array(NoteSchema) })),
});
/** Adds a note. */
export const AddNote = commandToken(`${ID}/add`, {
  expose: ["agent", "mcp"],
  input: json(v.strictObject({ text: Text })),
  output: json(NoteSchema),
});
/** Adds a note whose text is asked in a dialog when absent; a notification says so. */
export const NewNote = commandToken(`${ID}/new-note`, {
  input: json(v.strictObject({ text: v.optional(v.string()) })),
  output: json(v.union([NoteSchema, v.object({ cancelled: v.literal(true) })])),
  errors: { empty: json(v.pipe(v.object({}), v.description("A note cannot be empty"))) },
});
export const RemoveNote = commandToken(`${ID}/remove`, {
  expose: ["agent", "mcp"],
  input: json(v.strictObject({ id: Id })),
  output: json(v.object({ id: v.string() })),
  errors: { "not-found": NotFound },
});
/** A note's text, for the page to copy (and a notification). */
export const CopyNote = commandToken(`${ID}/copy`, {
  access: "read",
  input: json(v.strictObject({ id: Id })),
  output: json(v.object({ text: v.string() })),
  errors: { "not-found": NotFound },
});
/** Opens the notes view. */
export const ShowNotes = commandToken(`${ID}/show`, {
  access: "read",
  output: json(v.object({ surfaceId: v.string() })),
});
