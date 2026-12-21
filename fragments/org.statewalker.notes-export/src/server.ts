// The notes-export fragment's server part, its package's `./server` entry, built and loaded apart
// from the runtime half: every export, in the fragment's own instance, and its
// Workflow "export" (workflow.ts: an export as a job, statewalker/statewalker-root#881). Removing
// the fragment keeps the exports (ADR fragment-lifecycle), so a reinstall finds them again. An
// export job keeps its export here once: the job's id names it, so its last step run again
// answers the export it already made. It knows no view: it announces each export as the typed
// change `ExportsChanged`, whoever made it (a command, the notes view's action, a job's last
// step), and the views that declare it reload.

import { changed, defineServer, type ServerOf } from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";
import type { Note } from "@statewalker/fragment.notes/api";
import {
  type Export,
  type ExportJobParams,
  type ExportsApi,
  ExportsChanged,
  VERSION,
} from "./api.js";
import { ExportFlow } from "./workflow.js";

const NoteSchema = s.object({ id: s.string(), text: s.string(), at: s.number() });
const ExportSchema = s.object({
  id: s.string(),
  at: s.number(),
  version: s.string(),
  notes: s.array(NoteSchema),
});

/** Its stored state: every export, the sequence their ids come from, and the export each export
 * job made, by the job's id. */
const state = {
  exports: s.array(ExportSchema, { default: [] }),
  seq: s.integer({ default: 0 }),
  job: s.map(s.string()),
};

const methods = {
  list: ({ state }): Export[] => state.get("exports"),
  /** Keeps an export of `notes`, stamped with `version` (this one's by default); an export job's
   * last step gives its `job`, so a step run again answers the export it already kept. */
  add: ({ state, emit }, notes: Note[], version: string = VERSION, job?: string): Export => {
    if (job) {
      const id = state.map("job").get(job);
      const kept = id && state.get("exports").find((e) => e.id === id);
      if (kept) return kept;
    }
    const seq = state.get("seq") + 1;
    const made: Export = { id: `e${seq}`, at: Date.now(), version, notes };
    state.put("seq", seq);
    state.put("exports", [...state.get("exports"), made]);
    if (job) state.map("job").put(job, made.id);
    emit(changed(ExportsChanged, { id: made.id }));
    return made;
  },
  /** Starts the Workflow "export" (workflow.ts) as a job of the caller's (`ctx.jobs`): its id. */
  exportJob: async ({ jobs }, title: string, params: ExportJobParams): Promise<string> => {
    if (!jobs) throw new Error("This host runs no Workflows");
    return jobs.start(ExportFlow, { title, params });
  },
} satisfies ServerOf<ExportsApi, typeof state>; // checked against the gateway's interface in api.ts

/** Its Workflow by name: the name is its identity on the hosts and in the jobs that store it, so
 * renaming it orphans those running (the contract test records it). */
export const server = defineServer(methods, { state, workflows: { export: ExportFlow } });
