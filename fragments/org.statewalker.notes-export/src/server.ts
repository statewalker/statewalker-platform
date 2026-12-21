// The notes-export fragment's server part: every export, in the fragment's own instance, and its
// Workflow "export" (workflow.ts: an export as a job, statewalker/statewalker-root#881). Removing
// the fragment keeps the exports (ADR fragment-lifecycle), so a reinstall finds them again. An
// export job keeps its export here once: the job's id names it, so its last step run again
// answers the export it already made. It knows no view: it announces each export as the typed
// change `ExportsChanged`, whoever made it (a command, the notes view's action, a job's last
// step), and the views that declare it reload.

import { changed, defineServer, type ServerMethods } from "@statewalker/core.kernel";
import type { Note } from "@statewalker/fragment.notes/api";
import { type Export, type ExportJobParams, ExportsChanged } from "./api.js";
import { ExportFlow } from "./workflow.js";

const methods = {
  list: ({ kv }): Export[] => kv.get<Export[]>("exports") ?? [],
  add: ({ kv, emit }, notes: Note[], version: string, job?: string): Export => {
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
    emit(changed(ExportsChanged, { id: made.id }));
    return made;
  },
  /** Starts the Workflow "export" (workflow.ts) as a job of the caller's (`ctx.jobs`): its id. */
  exportJob: async ({ jobs }, title: string, params: ExportJobParams): Promise<string> => {
    if (!jobs) throw new Error("This host runs no Workflows");
    return jobs.start("export", { title, params });
  },
} satisfies ServerMethods;

export const server = defineServer(methods, { workflows: { export: ExportFlow } });
