// The sites fragment's server half: it starts the writing of a site as a job of the caller's (the
// Workflow "write"), and keeps which job writes each site now, and the sites written here once,
// whose files the runtime follows.

import { defineServer, type ServerOf } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import type { SiteJobsApi, WriteParams } from "./api.js";
import { WriteFlow } from "./workflow.js";

const state = { active: s.map(s.string()), sites: s.map(s.string()) };

const methods = {
  start: async ({ jobs, state }, title: string, params: WriteParams): Promise<string> => {
    if (!jobs) throw new Error("This host runs no jobs");
    const site = String(params.site);
    const id = await jobs.start(WriteFlow, { title, params, resources: [site] });
    state.map("active").put(site, id);
    state.map("sites").put(site, id);
    return id;
  },
  active: ({ state }, site: string): string | null => state.map("active").get(String(site)) ?? null,
  ended: ({ state }, site: string, job: string): null => {
    if (state.map("active").get(String(site)) === job) state.map("active").delete(String(site));
    return null;
  },
  known: ({ state }): string[] =>
    state
      .map("sites")
      .list()
      .map(([site]) => site),
  forget: ({ state }, site: string): null => {
    state.map("sites").delete(String(site));
    return null;
  },
} satisfies ServerOf<SiteJobsApi, typeof state>;

/** Its Workflow's name is its identity on the hosts and in the jobs that store it. */
export const server = defineServer(methods, { state, workflows: { write: WriteFlow } });
