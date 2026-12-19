// The notes-export fragment's server half: every export, in the fragment's own instance. Removing
// the fragment keeps it (ADR fragment-lifecycle), so a reinstall finds the exports again. An
// export job (workflow.ts, statewalker/statewalker-root#881) keeps its export here once: the job's
// id names it, so its last step run again answers the export it already made.

import { defineServer, type FragmentLink } from "@statewalker/core.kernel";
import type { Note } from "@statewalker/fragment.notes/api";
import type { Export, ExportJobParams } from "./api.js";

export const server = defineServer({
  list: ({ kv }): Export[] => kv.get<Export[]>("exports") ?? [],
  add: ({ kv }, notes: Note[], version: string, job?: string): Export => {
    if (job) {
      const id = kv.get<string>(`job:${job}`);
      const kept = id && (kv.get<Export[]>("exports") ?? []).find((e) => e.id === id);
      if (kept) return kept;
    }
    const seq = (kv.get<number>("seq") ?? 0) + 1;
    const made: Export = { id: `e${seq}`, at: Date.now(), version, notes };
    kv.put("seq", seq);
    kv.put("exports", [...(kv.get<Export[]>("exports") ?? []), made]);
    if (job) kv.put(`job:${job}`, made.id);
    return made;
  },
  /** Starts the Workflow "export" (workflow.ts) as a job of the caller's (`ctx.jobs`): its id. */
  exportJob: async ({ jobs }, title: string, params: ExportJobParams): Promise<string> => {
    if (!jobs) throw new Error("This host runs no Workflows");
    return jobs.start("export", { title, params });
  },
});

export type Link = FragmentLink<typeof server>;
