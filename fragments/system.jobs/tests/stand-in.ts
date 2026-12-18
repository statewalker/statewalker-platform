// A stand-in for a fragment whose long work runs as jobs (statewalker/statewalker-root#880): its
// Workflow "work" runs `steps` steps, each logging a line and reporting progress; with `gate`, each
// step first waits for an event "go" (the job waits: a cancel ends it at once); with `long`, each
// step runs until its job's abort signal (a cancel stops it early, and no step starts after); with
// `fail`, its first step throws and is not retried (the job errors). Its commands start a job as
// their caller and open a gate.

import {
  command,
  commandToken,
  defineFragment,
  defineServer,
  type FragmentLink,
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "@statewalker/core.kernel";

export const STAND_IN = "test.jobs-work";

export interface WorkParams {
  steps: number;
  gate?: boolean;
  long?: boolean;
  fail?: boolean;
}

export class Work extends WorkflowEntrypoint<WorkParams> {
  async run(event: WorkflowEvent<WorkParams>, step: WorkflowStep) {
    const { steps, gate, long, fail } = event.payload;
    const job = this.env.job;
    for (let i = 0; i < steps; i++) {
      if (gate) await step.waitForEvent(`gate-${i}`, { type: "go", timeout: "1 hour" });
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

const server = defineServer({
  start: async ({ jobs }, title: string, params: WorkParams) => {
    if (!jobs) throw new Error("This host runs no jobs");
    return jobs.start("work", { title, params });
  },
  go: async ({ workflows }, job: string) => {
    await (await workflows?.work?.get(job))?.sendEvent({ type: "go" });
  },
});

export const StartWork = commandToken<WorkParams & { title: string }, { job: string }>(
  `${STAND_IN}/start`,
  { access: "read", expose: ["agent"] },
);
export const Go = commandToken<{ job: string }, { ok: true }>(`${STAND_IN}/go`, {
  access: "read",
});

export const standIn = defineFragment({
  id: STAND_IN,
  version: "1.0.0",
  title: "Work (tests)",
  server,
  bindings: { workflows: [{ name: "work", class: Work }] },
  contributes: (f: FragmentLink<typeof server>) => [
    command(
      StartWork,
      async (scope, { title, ...params }) => ({
        job: await f.for(scope.caller).server.start(String(title), params),
      }),
      "Start work",
    ),
    command(
      Go,
      async (_scope, { job }) => {
        await f.server.go(String(job));
        return { ok: true as const };
      },
      "Go",
    ),
  ],
});
