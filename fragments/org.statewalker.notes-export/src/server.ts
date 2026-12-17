// The notes-export fragment's server half: every export, in the fragment's own instance. Removing
// the fragment keeps it (ADR fragment-lifecycle), so a reinstall finds the exports again.

import { defineServer, type FragmentLink } from "@statewalker/core.kernel";
import type { Note } from "@statewalker/fragment.notes/api";
import type { Export } from "./api.js";

export const server = defineServer({
  list: ({ kv }): Export[] => kv.get<Export[]>("exports") ?? [],
  add: ({ kv }, notes: Note[], version: string): Export => {
    const seq = (kv.get<number>("seq") ?? 0) + 1;
    const made: Export = { id: `e${seq}`, at: Date.now(), version, notes };
    kv.put("seq", seq);
    kv.put("exports", [...(kv.get<Export[]>("exports") ?? []), made]);
    return made;
  },
});

export type Link = FragmentLink<typeof server>;
