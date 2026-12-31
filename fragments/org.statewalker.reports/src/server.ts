// The reports' server half: it starts a report as a job of its caller (the Workflow "make").

import { defineServer, type ServerOf } from "@statewalker/core.sdk";
import type { MakeParams, ReportJobsApi } from "./api.js";
import { MakeFlow } from "./workflow.js";

const methods = {
  start: async ({ jobs }, title: string, params: MakeParams): Promise<string> => {
    if (!jobs) throw new Error("This host runs no jobs");
    return jobs.start(MakeFlow, { title, params, resources: [params.uri] });
  },
} satisfies ServerOf<ReportJobsApi>;

/** Its Workflow's name is its identity on the hosts and in the jobs that store it. */
export const server = defineServer(methods, { workflows: { make: MakeFlow } });
