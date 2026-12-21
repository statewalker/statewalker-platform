// The hello fragment's server part (its Durable Object, one per app runtime), its package's
// `./server` entry, built and loaded apart from the runtime half: the count of greetings and the
// last name, which survive its sleep, and its Workflow, a greeting later (ADR
// fragment-declaration-api, point 4: Workflows only here). It knows no view: it announces each
// greeting as the typed change `GreetingsChanged`, and the views that declare it reload.

import {
  changed,
  defineServer,
  failed,
  type ServerOf,
  type WorkflowRun,
  workflow,
  workflowOf,
} from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";
import {
  type GreeterApi,
  type GreetingJobStatus,
  type Greetings,
  GreetingsChanged,
} from "./api.js";

export interface GreetLaterParams {
  name: string;
  seconds: number;
  greeting: string;
}

/** Its stored state: the count of greetings and the last name. */
const state = {
  count: s.integer({ default: 0 }),
  last: s.nullable(s.string(), { default: null }),
};

const methods = {
  greetings: ({ state }): Greetings => ({ count: state.get("count"), last: state.get("last") }),
  greet: ({ state, emit }, name: string): number => {
    const count = state.get("count") + 1;
    state.put("count", count);
    state.put("last", name);
    emit(changed(GreetingsChanged, { count, last: name }));
    return count;
  },
  /** Starts a greeting later as a job of the caller's (`ctx.jobs`): its id. */
  greetLater: async ({ jobs }, title: string, params: GreetLaterParams): Promise<string> => {
    if (!jobs) throw new Error("This host runs no Workflows");
    return jobs.start(greetLater, { title, params });
  },
  /** A greeting job's status; the declared error "not-found", as data, for no such job. */
  greetingJob: async (ctx, job: string) => {
    const instance = await workflowOf(ctx, greetLater)
      .get(job)
      .catch(() => undefined);
    if (!instance) return failed("not-found", { job });
    const { status, output, error } = await instance.status();
    const answer: GreetingJobStatus = {
      status,
      ...(output != null ? { output } : {}),
      ...(error ? { error } : {}),
    };
    return answer;
  },
} satisfies ServerOf<GreeterApi, typeof state>; // the gateway's methods, each with its context

/** A greeting later: it sleeps, then greets once in a step. A host that restarts while it sleeps
 * runs it again from its last completed step, so the greeting is counted once. Its step logs a
 * line and reports its progress (`job`); system.jobs lists, follows and cancels it. Its result
 * types the `output` of its instances' status (`workflowOf(ctx, greetLater)`). */
const greetLater = workflow(
  async ({
    payload: { name, seconds, greeting },
    step,
    server,
    job,
  }: WorkflowRun<GreetLaterParams, ServerOf<GreeterApi>>) => {
    await step.sleep("wait", seconds * 1000);
    const count = await step.do("greet", async () => {
      await job?.log(`Greeting ${name}`);
      const n = await server.greet(name);
      await job?.progress({ done: 1, total: 1 });
      return n;
    });
    return { message: `${greeting}, ${name}!`, count };
  },
);

/** Its Workflows by name: each name is the Workflow's identity on the hosts and in the jobs and
 * instances that store it, so renaming one orphans those running (the contract test records them). */
export const server = defineServer(methods, {
  state,
  workflows: { "greet-later": greetLater },
});
