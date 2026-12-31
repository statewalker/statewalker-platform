// The reports' server half: it starts a report as a job of its caller (the Workflow "make"), and
// keeps what each was asked, so that one that failed can be tried again.

import { changed, defineServer, type ServerOf } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import { type MakeParams, type ReportJobsApi, ReportsChanged } from "./api.js";
import { MakeFlow } from "./workflow.js";

const Params = s.object({
  collection: s.string(),
  recipe: s.string(),
  about: s.optional(s.string()),
  uri: s.string(),
});
const state = {
  /** What was asked, by job; the last asked last. */
  asked: s.record(Params, { default: {} }),
};
/** The most kept. */
const KEPT = 100;

const methods = {
  start: async ({ jobs, state }, title: string, params: MakeParams): Promise<string> => {
    if (!jobs) throw new Error("This host runs no jobs");
    const job = await jobs.start(MakeFlow, { title, params, resources: [params.uri] });
    // the page is asked for anew: what was asked for it before is over
    const others = Object.entries(state.get("asked")).filter(([, p]) => p.uri !== params.uri);
    state.put("asked", Object.fromEntries([...others, [job, params] as const].slice(-KEPT)));
    return job;
  },
  asked: ({ state }) => state.get("asked") as Record<string, MakeParams>,
  forget: ({ state, emit }, jobs: string[]): void => {
    const left = Object.entries(state.get("asked")).filter(([job]) => !jobs.includes(job));
    state.put("asked", Object.fromEntries(left));
    emit(changed(ReportsChanged, {}));
  },
} satisfies ServerOf<ReportJobsApi, typeof state>;

/** Its Workflow's name is its identity on the hosts and in the jobs that store it. */
export const server = defineServer(methods, { state, workflows: { make: MakeFlow } });
