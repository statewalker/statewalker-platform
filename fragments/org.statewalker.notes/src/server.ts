// The notes fragment's server part, its package's `./server` entry, built and loaded apart from
// the runtime half: the notes, kept in the fragment's own instance (one per app runtime), so they
// survive its sleep. It answers a missing note as the declared error "not-found", as data. It
// knows no view: it announces each change as the typed change `NotesChanged`, and the views that
// declare it reload.

import { changed, defineServer, failed, type ServerOf } from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";
import { type Note, type NotesApi, NotesChanged } from "./api.js";

/** Its stored state: the notes, and the sequence their ids come from. */
const state = {
  notes: s.array(s.object({ id: s.string(), text: s.string(), at: s.number() }), { default: [] }),
  seq: s.integer({ default: 0 }),
};

const methods = {
  list: ({ state }): Note[] => state.get("notes"),
  /** Adds a note of `text`, trimmed. */
  add: ({ state, emit }, text: string): Note => {
    const seq = state.get("seq") + 1;
    const note: Note = { id: `n${seq}`, text: text.trim(), at: Date.now() };
    state.put("seq", seq);
    state.put("notes", [...state.get("notes"), note]);
    emit(changed(NotesChanged, { added: note.id }));
    return note;
  },
  /** Removes a note, and answers it; the declared error "not-found", as data, for none. */
  remove: ({ state, emit }, id: string) => {
    const notes = state.get("notes");
    const note = notes.find((n) => n.id === id);
    if (!note) return failed("not-found", { id });
    state.put(
      "notes",
      notes.filter((n) => n.id !== id),
    );
    emit(changed(NotesChanged, { removed: id }));
    return note;
  },
} satisfies ServerOf<NotesApi, typeof state>; // checked against the gateway's interface in api.ts

export const server = defineServer(methods, { state });
