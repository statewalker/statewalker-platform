// The hello fragment's server part (its Durable Object, one per app runtime), its package's
// `./server` entry, built and loaded apart from the runtime half: the count of greetings and the
// last name, which survive its sleep, and its Workflow, a greeting later (ADR
// fragment-declaration-api, point 4: Workflows only here). It knows no view: it announces each
// greeting as the typed change `GreetingsChanged`, and the views that declare it reload.

import { changed, defineServer, failed, type ServerOf, workflow } from "@statewalker/core.kernel";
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

const methods = {
  greetings: ({ kv }): Greetings => ({
    count: kv.get<number>("count") ?? 0,
    last: kv.get<string>("last") ?? null,
  }),
  greet: ({ kv, emit }, name: string): number => {
    const count = (kv.get<number>("count") ?? 0) + 1;
    kv.put("count", count);
    kv.put("last", name);
    emit(changed(GreetingsChanged, { count, last: name }));
    return count;
  },
  /** Starts a greeting later as a job of the caller's (`ctx.jobs`): its id. */
  greetLater: async ({ jobs }, title: string, params: GreetLaterParams): Promise<string> => {
    if (!jobs) throw new Error("This host runs no Workflows");
    return jobs.start("greet-later", { title, params });
  },
  /** A greeting job's status; the declared error "not-found", as data, for no such job. */
  greetingJob: async ({ workflows }, job: string) => {
    const flow = workflows?.["greet-later"];
    if (!flow) throw new Error("This host runs no Workflows");
    const instance = await flow.get(job).catch(() => undefined);
    if (!instance) return failed("not-found", { job });
    const { status, output, error } = await instance.status();
    const answer: GreetingJobStatus = {
      status,
      ...(output != null ? { output: output as GreetingJobStatus["output"] } : {}),
      ...(error ? { error } : {}),
    };
    return answer;
  },
} satisfies ServerOf<GreeterApi>; // the gateway's methods, each with its context

/** A greeting later: it sleeps, then greets once in a step. A host that restarts while it sleeps
 * runs it again from its last completed step, so the greeting is counted once. Its step logs a
 * line and reports its progress (`job`); system.jobs lists, follows and cancels it. */
const greetLater = workflow<GreetLaterParams, typeof methods>(
  async ({ payload: { name, seconds, greeting }, step, server, job }) => {
    await step.sleep("wait", seconds * 1000);
    const count = (await step.do("greet", async () => {
      await job?.log(`Greeting ${name}`);
      const n = await server.greet(name);
      await job?.progress({ done: 1, total: 1 });
      return n;
    })) as number;
    return { message: `${greeting}, ${name}!`, count };
  },
);

export const server = defineServer(methods, { workflows: { "greet-later": greetLater } });
