// The build fragment's server half (statewalker/statewalker-root#882): it starts a build as a job
// of the caller's (`ctx.jobs`, the Workflow "build", workflow.ts), and keeps, per build (one
// builder over one project), the job that runs it now: after the app runtime sleeps or the host
// restarts, the runtime finds that job again (to wait for it, or for Clean to cancel it) and never
// starts a second one beside it.

import { defineServer } from "@statewalker/core.kernel";
import { BuildFlow, type BuildParams } from "./workflow.js";

const active = (key: string) => `active/${key}`;

export const server = defineServer(
  {
    /** Starts the build `key` as a job of the caller's: its id. */
    startBuild: async (
      { jobs, kv },
      title: string,
      key: string,
      params: BuildParams,
    ): Promise<string> => {
      if (!jobs) throw new Error("This host runs no jobs");
      const id = await jobs.start("build", { title, params });
      kv.put(active(String(key)), id);
      return id;
    },
    /** The job that runs build `key` now, if one was started and has not been told it ended. */
    activeBuild: ({ kv }, key: string): string | null =>
      kv.get<string>(active(String(key))) ?? null,
    /** Build `key`'s job `id` ended: it runs no more. */
    endBuild: ({ kv }, key: string, id: string): null => {
      if (kv.get<string>(active(String(key))) === id) kv.delete(active(String(key)));
      return null;
    },
  },
  { workflows: { build: BuildFlow } },
);
