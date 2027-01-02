// A stand-in for a fragment whose long work runs as jobs (statewalker/statewalker-root#880): its
// Workflow "work" runs `steps` steps, each logging a line and reporting progress; with `gate`, each
// step first waits for an event "go" (the job waits: a cancel ends it at once); with `long`, each
// step runs until its job's abort signal (a cancel stops it early, and no step starts after); with
// `fail`, its first step throws and is not retried (the job errors); with `ask`, each gate waits
// on a person (an `ask-user`, an approval: `job.waitOn`). Its commands start a job as their caller
// and open a gate.

import {
  adapter,
  adapterToken,
  command,
  commandToken,
  defineFragment,
  defineServer,
  forward,
  type JobWaitsOn,
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
  workflowOf,
} from "@statewalker/core.sdk";

import { s } from "@statewalker/core.sdk/schema";
import { Workbench } from "@statewalker/system.workbench/api";
export const STAND_IN = "test.jobs-work";

export interface WorkParams {
  steps: number;
  gate?: boolean;
  long?: boolean;
  fail?: boolean;
  /** Each gate waits on a person: the job says so while it waits (`JobInfo.waitsOn`). */
  ask?: JobWaitsOn;
  /** A path ("w/secret"): the run asks its server half who it runs for, and their access at
   * its URI (the path, not the URI: a command naming a URI hidden from its caller is refused at
   * the runtime's entry). */
  who?: string;
  /** The files it works on (`JobInfo.resources`). */
  resources?: string[];
}

export class Work extends WorkflowEntrypoint<WorkParams> {
  async run(event: WorkflowEvent<WorkParams>, step: WorkflowStep) {
    const { steps, gate, long, fail, who, ask } = event.payload;
    const job = this.env.job;
    if (who) {
      // with `gate`, it asks only once the gate opens: who it runs for then
      if (gate) await step.waitForEvent("gate-who", { type: "go", timeout: "1 hour" });
      return step.do("who", { retries: { limit: 0, delay: 0 } }, async () =>
        this.env.server("whoami", `resource://${who}`),
      );
    }
    for (let i = 0; i < steps; i++) {
      if (gate) {
        const wait = () => step.waitForEvent(`gate-${i}`, { type: "go", timeout: "1 hour" });
        await (ask && job ? job.waitOn(ask, wait) : wait());
      }
      await step.do(`step-${i}`, { retries: { limit: 0, delay: 0 } }, async () => {
        await job?.log(`step ${i + 1} of ${steps}`);
        if (fail) throw new Error("the disk is full");
        if (long)
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, 20_000);
            job?.signal.addEventListener("abort", () => {
              clearTimeout(timer);
              resolve();
            });
          });
        if (job?.signal.aborted) await job.log(`step ${i + 1} stopped`);
        await job?.progress({ done: i + 1, total: steps });
        return i;
      });
    }
    return { steps };
  }
}

const server = defineServer(
  {
    /** Who a call runs for, and what they may do at `uri` (`ctx.access`). */
    whoami: async ({ envelope, access }, uri: string) => ({
      principal: envelope.principal ?? null,
      agent: envelope.agent ?? null,
      access: (await access.check([uri]))[uri],
    }),
    start: async ({ jobs }, title: string, params: WorkParams) => {
      if (!jobs) throw new Error("This host runs no jobs");
      const { resources } = params;
      return jobs.start(Work, { title, params, ...(resources ? { resources } : {}) });
    },
    go: async (ctx, job: string) => {
      await (await workflowOf(ctx, Work).get(job)).sendEvent({ type: "go" });
    },
    /** Ends the run through its instance: the job is not told. */
    terminate: async (ctx, job: string) => {
      await (await workflowOf(ctx, Work).get(job)).terminate();
    },
  },
  { workflows: { work: Work } },
);

export const StartWork = commandToken(`${STAND_IN}/start`, {
  title: "Start",
  access: "read",
  expose: ["agent"],
  input: s.json<WorkParams & { title: string; said?: string }>({ type: "object" }),
  output: s.json<{ job: string }>({ type: "object" }),
});
export const Go = commandToken(`${STAND_IN}/go`, {
  title: "Go",
  access: "read",
  input: s.json<{ job: string }>({ type: "object" }),
  output: s.json<{ ok: true }>({ type: "object" }),
});
export const Terminate = commandToken(`${STAND_IN}/terminate`, {
  title: "Terminate",
  access: "read",
  input: s.json<{ job: string }>({ type: "object" }),
  output: s.json<{ ok: true }>({ type: "object" }),
});

/** The stand-in's gateway to its server part, as the caller: a job of theirs. */
const Worker = adapterToken<{
  start(title: string, params: WorkParams): Promise<string>;
  go(job: string): Promise<void>;
  terminate(job: string): Promise<void>;
}>(`${STAND_IN}/worker`);

export const standIn = defineFragment({
  id: STAND_IN,
  title: "Work (tests)",
  server,
  contributes: [
    adapter(Worker, forward("start", "go", "terminate")),
    command(
      StartWork,
      async (ctx, { title, said, ...params }) => {
        const job = await ctx.get(Worker).start(String(title), params);
        const user = ctx.runtime.principal({ caller: ctx.caller as string }).user;
        if (said) ctx.get(Workbench).notify("info", said, { user, job });
        return { job };
      },
      { title: "Start work" },
    ),
    command(
      Go,
      async (ctx, { job }) => {
        await ctx.get(Worker).go(String(job));
        return { ok: true as const };
      },
      { title: "Go" },
    ),
    command(
      Terminate,
      async (ctx, { job }) => {
        await ctx.get(Worker).terminate(String(job));
        return { ok: true as const };
      },
      { title: "Terminate" },
    ),
  ],
});
