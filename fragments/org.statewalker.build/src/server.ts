// The build fragment's server half (statewalker/statewalker-root#882): it starts a build as a job
// of the caller's (`ctx.jobs`, the Workflow "build", workflow.ts), and keeps, per build (one
// builder over one project), the job that runs it now: after the app runtime sleeps or the host
// restarts, the runtime finds that job again (to wait for it, or for Clean to cancel it) and never
// starts a second one beside it. The package's `./server` entry, built and loaded apart from the
// runtime half; its methods are checked against the gateway's interface (`ServerOf<BuildJobsApi>`).

import { defineServer, type ServerOf } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import type { FilesRpc } from "@statewalker/webrun-files-rpc";
import type { BuildJobsApi } from "./api.js";
import { filesRpc, writeBytes } from "./builder.js";
import { BuildFlow, type BuildParams } from "./workflow.js";

const CHAIN_STORAGE = { backend: "sqlite", root: "chain" } as const;
interface ChainFiles {
  rpc(method: keyof FilesRpc, args: unknown[]): Promise<unknown>;
  put(texts: [path: string, text: string | null][]): Promise<null>;
}

/** Its stored state: the job that runs each build now (`active/<key>`). */
const state = { active: s.map(s.string()) };

const methods = {
  /** The chain's products (chain.ts), in the instance's own storage, as webrun-files-rpc. */
  rpc: async ({ files }, ...call: Parameters<ChainFiles["rpc"]>) =>
    filesRpc(await files(CHAIN_STORAGE), ...call),
  /** Writes many of them in one call (null: removed). */
  put: async ({ files }, texts: [path: string, text: string | null][]): Promise<null> => {
    const fs = await files(CHAIN_STORAGE);
    for (const [path, text] of texts)
      if (text !== null) await writeBytes(fs, path, text);
      else if (await fs.exists(path)) await fs.remove(path);
    return null;
  },
  /** Starts the build `key` as a job of the caller's: its id. */
  start: async (
    { jobs, state },
    title: string,
    key: string,
    params: BuildParams,
  ): Promise<string> => {
    if (!jobs) throw new Error("This host runs no jobs");
    const id = await jobs.start(BuildFlow, { title, params, resources: [params.project] });
    state.map("active").put(String(key), id);
    return id;
  },
  /** The job that runs build `key` now, if one was started and has not been told it ended. */
  active: ({ state }, key: string): string | null => state.map("active").get(String(key)) ?? null,
  /** Build `key`'s job `id` ended: it runs no more. */
  ended: ({ state }, key: string, id: string): null => {
    if (state.map("active").get(String(key)) === id) state.map("active").delete(String(key));
    return null;
  },
} satisfies ServerOf<BuildJobsApi & ChainFiles, typeof state>;

/** Its Workflow by name: the name is its identity on the hosts and in the jobs that store it, so
 * renaming it orphans those running (the contract test records it). */
export const server = defineServer(methods, { state, workflows: { build: BuildFlow } });
