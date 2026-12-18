// The hello fragment's server half: the count of greetings and the last name, kept in the
// fragment's own instance (one per app runtime), so they survive its sleep.

import { defineServer, type FragmentLink, type Workflow } from "@statewalker/core.kernel";
import type { GreetingJobStatus, Greetings } from "./api.js";
import type { GreetLaterParams } from "./workflow.js";

/** The fragment's Workflow "greet-later", where the host runs Workflows. */
const greetLater = (workflows: Readonly<Record<string, Workflow>> | undefined) => {
  const workflow = workflows?.["greet-later"];
  if (!workflow) throw new Error("This host runs no Workflows");
  return workflow as Workflow<GreetLaterParams>;
};

export const server = defineServer({
  greetings: ({ kv }): Greetings => ({
    count: kv.get<number>("count") ?? 0,
    last: kv.get<string>("last") ?? null,
  }),
  greet: ({ kv }, name: string): number => {
    const count = (kv.get<number>("count") ?? 0) + 1;
    kv.put("count", count);
    kv.put("last", name);
    return count;
  },
  /** Starts a greeting later (workflow.ts) as a job of the caller's (`ctx.jobs`): its id. */
  greetLater: async ({ jobs }, title: string, params: GreetLaterParams): Promise<string> => {
    if (!jobs) throw new Error("This host runs no Workflows");
    return jobs.start("greet-later", { title, params });
  },
  /** A greeting job's status. */
  greetingJob: async ({ workflows }, job: string): Promise<GreetingJobStatus> => {
    const { status, output, error } = await (await greetLater(workflows).get(job)).status();
    return {
      status,
      ...(output != null ? { output: output as GreetingJobStatus["output"] } : {}),
      ...(error ? { error } : {}),
    };
  },
});

export type Settings = { greeting: string };
export type Link = FragmentLink<typeof server, Settings>;
