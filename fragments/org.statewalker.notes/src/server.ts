// The notes fragment's server part, its package's `./server` entry, built and loaded apart from
// the runtime half: the notes, kept in the fragment's own instance (one per app runtime), so they
// survive its sleep. It answers a missing note as the declared error "not-found", as data. It
// knows no view: it announces each change as the typed change `NotesChanged`, and the views that
// declare it reload.

import { changed, defineServer, failed, type ServerOf } from "@statewalker/core.kernel";
import { type Note, type NotesApi, NotesChanged } from "./api.js";

const methods = {
  list: ({ kv }): Note[] => kv.get<Note[]>("notes") ?? [],
  /** Adds a note of `text`, trimmed. */
  add: ({ kv, emit }, text: string): Note => {
    const seq = (kv.get<number>("seq") ?? 0) + 1;
    const note: Note = { id: `n${seq}`, text: text.trim(), at: Date.now() };
    kv.put("seq", seq);
    kv.put("notes", [...(kv.get<Note[]>("notes") ?? []), note]);
    emit(changed(NotesChanged, { added: note.id }));
    return note;
  },
  /** Removes a note, and answers it; the declared error "not-found", as data, for none. */
  remove: ({ kv, emit }, id: string) => {
    const notes = kv.get<Note[]>("notes") ?? [];
    const note = notes.find((n) => n.id === id);
    if (!note) return failed("not-found", { id });
    kv.put(
      "notes",
      notes.filter((n) => n.id !== id),
    );
    emit(changed(NotesChanged, { removed: id }));
    return note;
  },
} satisfies ServerOf<NotesApi>; // checked against the gateway's interface in api.ts

export const server = defineServer(methods);
