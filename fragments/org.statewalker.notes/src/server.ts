// The notes fragment's server half: the notes, kept in the fragment's own instance (one per app
// runtime), so they survive its sleep.

import { defineServer, type FragmentLink } from "@statewalker/core.kernel";
import type { Note } from "./api.js";

export const server = defineServer({
  list: ({ kv }): Note[] => kv.get<Note[]>("notes") ?? [],
  add: ({ kv }, text: string): Note => {
    const seq = (kv.get<number>("seq") ?? 0) + 1;
    const note: Note = { id: `n${seq}`, text, at: Date.now() };
    kv.put("seq", seq);
    kv.put("notes", [...(kv.get<Note[]>("notes") ?? []), note]);
    return note;
  },
  remove: ({ kv }, id: string): Note | undefined => {
    const notes = kv.get<Note[]>("notes") ?? [];
    const note = notes.find((n) => n.id === id);
    if (note)
      kv.put(
        "notes",
        notes.filter((n) => n.id !== id),
      );
    return note;
  },
});

export type Settings = { sort: "added" | "alphabetical"; "copy-buttons": boolean };
export type Link = FragmentLink<typeof server, Settings>;
