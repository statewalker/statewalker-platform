// The notes fragment's server part, its package's `./server` entry, built and loaded apart from
// the runtime half: when each quick note's file was added (a file knows only its last change), and
// the notes themselves for an application with no project, kept in the fragment's own instance (one
// per app runtime), so they survive its sleep. It answers a missing note as the declared error
// "not-found", as data. It knows no view: it announces each change as the typed change
// `NotesChanged`, and the views that declare it reload.

import {
  changed,
  defineServer,
  failed,
  type ServerContext,
  type ServerOf,
} from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import { type KeptNotesApi, type Note, NotesChanged } from "./api.js";

/** Its stored state: the notes that are not files, the sequence their ids come from, and when each
 * file was added, by its address. */
const state = {
  notes: s.array(s.object({ id: s.string(), text: s.string(), at: s.number() }), { default: [] }),
  seq: s.integer({ default: 0 }),
  added: s.record(s.number(), { default: {} }),
};

type Ctx = ServerContext<typeof state>;

/** Now, after every note there is: two added at once keep their order. */
const next = ({ state }: Ctx) =>
  Math.max(
    Date.now(),
    ...Object.values(state.get("added")).map((at) => at + 1),
    ...state.get("notes").map(({ at }) => at + 1),
  );

const methods = {
  kept: ({ state }) => ({ notes: state.get("notes"), added: state.get("added") }),
  /** Adds a note of `text`, trimmed. */
  add: (ctx, text: string, at?: number): Note => {
    const { state, emit } = ctx;
    const seq = state.get("seq") + 1;
    const note: Note = { id: `n${seq}`, text: text.trim(), at: at ?? next(ctx) };
    state.put("seq", seq);
    state.put(
      "notes",
      [...state.get("notes"), note].sort((a, b) => a.at - b.at),
    );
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
  /** The note `id` is the file `uri` now. */
  filed: ({ state }, id: string, uri: string, at: number): void => {
    // when it was added first: a drop that fails after it leaves the note, which is filed again
    state.put("added", { ...state.get("added"), [uri]: at });
    state.put(
      "notes",
      state.get("notes").filter((n) => n.id !== id),
    );
  },
  /** The file `uri` was added, the others being `there`: those gone are forgotten. */
  added: (ctx, uri: string, there: string[], was?: number): number => {
    const { state, emit } = ctx;
    const at = was ?? next(ctx);
    const known = state.get("added");
    const left = there.flatMap((one) => {
      const when = known[one];
      return when === undefined ? [] : [[one, when] as const];
    });
    state.put("added", { ...Object.fromEntries(left), [uri]: at });
    emit(changed(NotesChanged, { added: uri }));
    return at;
  },
  gone: ({ state, emit }, uri: string): void => {
    const { [uri]: _, ...left } = state.get("added");
    state.put("added", left);
    emit(changed(NotesChanged, { removed: uri }));
  },
} satisfies ServerOf<KeptNotesApi, typeof state>; // checked against the interface in api.ts

export const server = defineServer(methods, { state });
