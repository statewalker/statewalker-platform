// The notes fragment's public contract (statewalker-root#831, N1: statewalker-platform's old
// apps/notes demo rebuilt on the platform), in the fragment declaration API (ADR
// fragment-declaration-api, statewalker/statewalker-root#1012): its id, its commands with their
// title, input, output and errors (in Valibot, plain JSON Schema at run time), its adapter (the
// only gateway to its server part), its actions point, its typed change and its view.

import {
  type AdapterToken,
  adapterToken,
  changeToken,
  commandToken,
} from "@statewalker/core.kernel";
import { toStandardJsonSchema as json } from "@valibot/to-json-schema";
import * as v from "valibot";

export const ID = "org.statewalker.notes";

const NoteSchema = v.object({
  id: v.pipe(v.string(), v.description("The note's id")),
  text: v.pipe(v.string(), v.description("The note's text")),
  at: v.pipe(v.number(), v.description("When it was added (ms)")),
});
/** A note as the fragment's instance keeps it: `at` is when it was added (ms). */
export type Note = v.InferOutput<typeof NoteSchema>;

const Text = v.pipe(v.string(), v.regex(/\S/), v.description("The note's text (not empty)"));
const Id = v.pipe(v.string(), v.description("The note's id (from list)"));
const NotFound = json(v.pipe(v.object({ id: v.string() }), v.description('No note "{id}"')));

/** The notes, for this fragment's commands and views and for other fragments (on the workspace):
 * the only part of the runtime half that knows the server part. It acts as its caller. */
export interface NotesApi {
  list(): Promise<Note[]>;
  /** Adds a note of `text`, trimmed. */
  add(text: string): Promise<Note>;
  /** Removes a note; undefined when there is none with that id. */
  remove(id: string): Promise<Note | undefined>;
}
export const Notes = adapterToken<NotesApi>(`${ID}/api`);

/** The actions point: any fragment provides `NoteActions` on the workspace, with a `title`
 * (translated by its own messages, `providers.org.statewalker.notes/action`), and the notes view
 * shows a button for each; the button runs it with the notes and the action's context (its
 * connection's caller), and shows its message. */
export interface NoteAction {
  run(notes: Note[], ctx: NoteActionContext): Promise<{ message: string }>;
}
/** What an action runs with: the notes view action's context (core.kernel's `Ctx`), whose
 * adapters act as the connection's caller. Its texts are the notes fragment's, so an action
 * translates its own message through `L10n`'s translator of its own fragment. */
export interface NoteActionContext {
  get<T>(token: AdapterToken<T>): T;
}
export const NoteActions = adapterToken<NoteAction>(`${ID}/action`);

/** The notes changed: one added or removed, by whatever caller. */
export const NotesChanged = changeToken<{ added?: string; removed?: string }>(`${ID}/changed`);

/** The notes view's object (one per runtime): every connection sees the same list. */
export const NOTES_VIEW = "notes";
export const NOTES_TYPE = `${ID}/notes`;

/** The notes, in the order they were added. */
export const ListNotes = commandToken(`${ID}/list`, {
  title: "List Notes",
  access: "read",
  expose: ["agent", "mcp"],
  input: json(v.strictObject({})),
  output: json(v.object({ notes: v.array(NoteSchema) })),
});
/** Adds a note (its text not empty). */
export const AddNote = commandToken(`${ID}/add`, {
  title: "Add Note",
  expose: ["agent", "mcp"],
  input: json(v.strictObject({ text: Text })),
  output: json(NoteSchema),
});
/** Adds a note whose text is asked in a dialog when absent (`unavailable` with no page to ask);
 * a notification says so. */
export const NewNote = commandToken(`${ID}/new-note`, {
  title: "New Note…",
  input: json(
    v.strictObject({
      text: v.optional(v.pipe(v.string(), v.description("The note's text; asked when absent"))),
    }),
  ),
  output: json(v.union([NoteSchema, v.object({ cancelled: v.literal(true) })])),
  errors: {
    empty: json(v.pipe(v.object({}), v.description("A note cannot be empty"))),
    unavailable: json(
      v.pipe(v.object({}), v.description("No page to ask the note's text: give it as `text`")),
    ),
  },
});
/** Removes a note. */
export const RemoveNote = commandToken(`${ID}/remove`, {
  title: "Remove Note",
  expose: ["agent", "mcp"],
  input: json(v.strictObject({ id: Id })),
  output: json(v.object({ id: v.pipe(v.string(), v.description("The removed note's id")) })),
  errors: { "not-found": NotFound },
});
/** A note's text, for the page to copy (and a notification). */
export const CopyNote = commandToken(`${ID}/copy`, {
  title: "Copy Note",
  access: "read",
  input: json(v.strictObject({ id: Id })),
  output: json(v.object({ text: v.pipe(v.string(), v.description("The note's text")) })),
  errors: { "not-found": NotFound },
});
/** Opens the notes view. */
export const ShowNotes = commandToken(`${ID}/show`, {
  title: "Notes",
  access: "read",
  output: json(v.object({ surfaceId: v.pipe(v.string(), v.description("The view's surface")) })),
});
