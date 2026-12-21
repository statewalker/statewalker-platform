// The build fragment's server half (statewalker/statewalker-root#882): it starts a build as a job
// of the caller's (`ctx.jobs`, the Workflow "build", workflow.ts), and keeps, per build (one
// builder over one project), the job that runs it now: after the app runtime sleeps or the host
// restarts, the runtime finds that job again (to wait for it, or for Clean to cancel it) and never
// starts a second one beside it. The package's `./server` entry, built and loaded apart from the
// runtime half; its methods are checked against the gateway's interface (`ServerOf<BuildJobsApi>`).

import { defineServer, type ServerOf } from "@statewalker/core.kernel";
import type { BuildJobsApi } from "./api.js";
import { BuildFlow, type BuildParams } from "./workflow.js";

const active = (key: string) => `active/${key}`;

const methods = {
  /** Starts the build `key` as a job of the caller's: its id. */
  start: async ({ jobs, kv }, title: string, key: string, params: BuildParams): Promise<string> => {
    if (!jobs) throw new Error("This host runs no jobs");
    const id = await jobs.start(BuildFlow, { title, params });
    kv.put(active(String(key)), id);
    return id;
  },
  /** The job that runs build `key` now, if one was started and has not been told it ended. */
  active: ({ kv }, key: string): string | null => kv.get<string>(active(String(key))) ?? null,
  /** Build `key`'s job `id` ended: it runs no more. */
  ended: ({ kv }, key: string, id: string): null => {
    if (kv.get<string>(active(String(key))) === id) kv.delete(active(String(key)));
    return null;
  },
} satisfies ServerOf<BuildJobsApi>;

/** Its Workflow by name: the name is its identity on the hosts and in the jobs that store it, so
 * renaming it orphans those running (the contract test records it). */
export const server = defineServer(methods, { workflows: { build: BuildFlow } });
