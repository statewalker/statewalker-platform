// The notes fragment's public contract (statewalker-root#831, N1: statewalker-platform's old
// apps/notes demo rebuilt on the platform), in the fragment declaration API (ADR
// fragment-declaration-api, statewalker/statewalker-root#1012): its id, its commands with their
// title, input, output and errors (in the kernel's schema API, plain JSON Schema as they are), its
// adapter (the only gateway to its server part), its actions point, its typed change and its view.
// Every key is `<id>/<local>`, built by `declare(ID)` from the id written once. It imports only
// the kernel's declaration and schema API, so a build can evaluate it into `api.json`.

import type { AdapterToken, Failed } from "@statewalker/core.kernel";
import { declare, type Infer, s } from "@statewalker/core.kernel/schema";

export const ID = "org.statewalker.notes";
const { command, adapter, change, viewObject } = declare(ID);

const NoteSchema = s.object({
  id: s.string({ description: "The note's id" }),
  text: s.string({ description: "The note's text" }),
  at: s.number({ description: "When it was added (ms)" }),
});
/** A note as the fragment's instance keeps it: `at` is when it was added (ms). */
export type Note = Infer<typeof NoteSchema>;

const Text = s.string({ pattern: /\S/, description: "The note's text (not empty)" });
const Id = s.string({ description: "The note's id (from list)" });
const NotFound = s.object({ id: s.string() }, { description: 'No note "{id}"' });

/** The notes, for this fragment's commands and views and for other fragments (on the workspace):
 * the only part of the runtime half that knows the server part. It acts as its caller. The
 * server part's methods are checked against it (`ServerOf<NotesApi>`, src/server.ts). */
export interface NotesApi {
  list(): Promise<Note[]>;
  /** Adds a note of `text`, trimmed. */
  add(text: string): Promise<Note>;
  /** Removes a note, and answers it; `RemoveNote`'s declared error "not-found", as data, when
   * there is none with that id (an error crossing RPC keeps none of its fields). */
  remove(id: string): Promise<Note | Failed<"not-found", { id: string }>>;
}
export const Notes = adapter<NotesApi>("api");

/** The actions point. Any fragment provides `NoteActions` on the workspace, with a `title`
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
export const NoteActions = adapter<NoteAction>("action");

/** The notes changed: one added or removed, by whatever caller. */
export const NotesChanged = change<{ added?: string; removed?: string }>("changed");

/** The notes view's object (one per runtime): every connection sees the same list. */
export const NotesView = viewObject("notes");
export const NOTES_VIEW = NotesView.id;
export const NOTES_TYPE = NotesView.type;

/** The notes, in the order they were added. */
export const ListNotes = command("list", {
  title: "List Notes",
  access: "read",
  expose: ["agent", "mcp"],
  input: {},
  output: s.object({ notes: s.array(NoteSchema) }),
});
/** Adds a note (its text not empty). */
export const AddNote = command("add", {
  title: "Add Note",
  expose: ["agent", "mcp"],
  input: { text: Text },
  output: NoteSchema,
});
/** Adds a note whose text is asked in a dialog when absent (`unavailable` with no page to ask);
 * a notification says so. */
export const NewNote = command("new-note", {
  title: "New Note…",
  input: {
    text: s.optional(s.string({ description: "The note's text; asked when absent" })),
  },
  output: s.union([NoteSchema, s.object({ cancelled: s.literal(true) })]),
  errors: {
    empty: s.object({}, { description: "A note cannot be empty" }),
    unavailable: s.object({}, { description: "No page to ask the note's text: give it as `text`" }),
  },
});
/** Removes a note. */
export const RemoveNote = command("remove", {
  title: "Remove Note",
  expose: ["agent", "mcp"],
  input: { id: Id },
  output: s.object({ id: s.string({ description: "The removed note's id" }) }),
  errors: { "not-found": NotFound },
});
/** A note's text, for the page to copy (and a notification). */
export const CopyNote = command("copy", {
  title: "Copy Note",
  access: "read",
  input: { id: Id },
  output: s.object({ text: s.string({ description: "The note's text" }) }),
  errors: { "not-found": NotFound },
});
/** Opens the notes view. */
export const ShowNotes = command("show", {
  title: "Notes",
  access: "read",
  output: s.object({ surfaceId: s.string({ description: "The view's surface" }) }),
});
