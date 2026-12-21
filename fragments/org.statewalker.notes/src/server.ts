// The notes fragment's server part: the notes, kept in the fragment's own instance (one per app
// runtime), so they survive its sleep. It knows no view: it announces each change as the typed
// change `NotesChanged`, and the views that declare it reload.

import { changed, defineServer } from "@statewalker/core.kernel";
import { type Note, NotesChanged } from "./api.js";

export const server = defineServer({
  list: ({ kv }): Note[] => kv.get<Note[]>("notes") ?? [],
  add: ({ kv, emit }, text: string): Note => {
    const seq = (kv.get<number>("seq") ?? 0) + 1;
    const note: Note = { id: `n${seq}`, text, at: Date.now() };
    kv.put("seq", seq);
    kv.put("notes", [...(kv.get<Note[]>("notes") ?? []), note]);
    emit(changed(NotesChanged, { added: note.id }));
    return note;
  },
  remove: ({ kv, emit }, id: string): Note | undefined => {
    const notes = kv.get<Note[]>("notes") ?? [];
    const note = notes.find((n) => n.id === id);
    if (!note) return undefined;
    kv.put(
      "notes",
      notes.filter((n) => n.id !== id),
    );
    emit(changed(NotesChanged, { removed: id }));
    return note;
  },
});

export type Settings = { sort: "added" | "alphabetical"; "copy-buttons": boolean };
