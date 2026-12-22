// The server half of the test fragment (statewalker/statewalker-root#983): two Workflows, one
// driven by its own API (`count`), one started as a job (`report`). Each step says which version
// of the code ran it (the test builds the archives with "v1" and "v2" in place of "compiled").
import {
  defineServer,
  type ServerContext,
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowRun,
  type WorkflowStep,
  workflow,
  workflowOf,
} from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";

const VERSION = "compiled";

const state = { hits: s.map(s.array(s.string())) };
type Ctx = ServerContext<typeof state>;
type Params = { nap: number };

/** A step, a sleep, a step, an event. */
const count = workflow(async ({ payload, step, server, event }: WorkflowRun<Params, Methods>) => {
  const one = await step.do("one", () => server.hit(event.instanceId, `one:${VERSION}`));
  await step.sleep("nap", payload.nap);
  const two = await step.do("two", () => server.hit(event.instanceId, `two:${VERSION}`));
  const go = await step.waitForEvent<string>("go", { type: "go", timeout: "1 hour" });
  return { one, two, go: go.payload };
});

/** As a job, a class: its progress, its log, a sleep a cancel ends, a runtime step. */
class Report extends WorkflowEntrypoint<Params> {
  async run({ payload, instanceId }: WorkflowEvent<Params>, step: WorkflowStep) {
    const { job, server, runtime } = this.env;
    await step.do("one", async () => String(await server("hit", instanceId, `one:${VERSION}`)));
    await job?.log(`log:${VERSION}`);
    await job?.progress({ done: 1, total: 2 });
    await step.sleep("nap", payload.nap);
    const where = await step.do("where", async () => String(await runtime?.("where")));
    await job?.progress({ done: 2, total: 2 });
    return { version: VERSION, where };
  }
}

const methods = {
  version: () => VERSION,
  start: async (ctx: Ctx, id: string, nap: number) =>
    (await workflowOf(ctx, count).create({ id, params: { nap } })).id,
  status: async (ctx: Ctx, id: string) => (await workflowOf(ctx, count).get(id)).status(),
  send: async (ctx: Ctx, id: string, payload: string) =>
    (await workflowOf(ctx, count).get(id)).sendEvent({ type: "go", payload }),
  startJob: async (ctx: Ctx, title: string, nap: number) => {
    if (!ctx.jobs) throw new Error("This host runs no jobs");
    return ctx.jobs.start(Report, { title, params: { nap } });
  },
  hit: (ctx: Ctx, id: string, hit: string) => {
    const hits = ctx.state.map("hits");
    hits.put(id, [...(hits.get(id) ?? []), hit]);
    return hit;
  },
  hits: (ctx: Ctx, id: string) => ctx.state.map("hits").get(id) ?? [],
  /** What another fragment's or runtime's id would meet: an instance this Workflow never made. */
  missing: async (ctx: Ctx) =>
    workflowOf(ctx, count)
      .get("never-made")
      .then(
        () => "found",
        (e: Error) => e.message,
      ),
  /** A keyed instance starts none: a run calls the main instance back. */
  keyed: (ctx: Ctx) => ({ workflows: ctx.workflows !== undefined, jobs: ctx.jobs !== undefined }),
  sandbox: async (ctx: Ctx) => {
    const worker = ctx.loader?.get("hello", () => ({
      compatibilityDate: "2026-11-01",
      mainModule: "hello.js",
      modules: { "hello.js": `export default { fetch: () => new Response("sandbox") };` },
    }));
    return worker ? (await worker.getEntrypoint().fetch("http://sandbox/")).text() : null;
  },
};
type Methods = Pick<typeof methods, "hit">;

export const server = defineServer(methods, { state, workflows: { count, report: Report } });
