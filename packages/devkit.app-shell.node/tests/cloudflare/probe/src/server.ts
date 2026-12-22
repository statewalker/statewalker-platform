// The server half of the measured fragment (statewalker/statewalker-root#984). The script builds
// it as "v1" and "v2" in place of "compiled".
import {
  defineServer,
  type ServerContext,
  type WorkflowRun,
  workflow,
  workflowOf,
} from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";

const VERSION = "compiled";

const state = { count: s.number(), due: s.number(), fired: s.number() };
type Ctx = ServerContext<typeof state>;

/** A step, a sleep, a step: each tells which version of the code ran it. */
const nap = workflow(async ({ payload, step }: WorkflowRun<{ ms: number }, object>) => {
  const one = await step.do("one", async () => VERSION);
  await step.sleep("nap", payload.ms);
  const two = await step.do("two", async () => VERSION);
  return { one, two };
});

const methods = {
  version: () => VERSION,
  inc: (ctx: Ctx) => {
    const n = (ctx.state.get("count") ?? 0) + 1;
    ctx.state.put("count", n);
    return n;
  },
  get: (ctx: Ctx) => ctx.state.get("count") ?? 0,
  /** Answers after `ms`: a call held in flight. */
  hold: async (_: Ctx, ms: number) => {
    await new Promise((r) => setTimeout(r, ms));
    return VERSION;
  },
  arm: (ctx: Ctx, ms: number) => {
    const due = Date.now() + ms;
    ctx.state.put("due", due);
    ctx.alarm.set(due);
    return due;
  },
  /** How late the alarm fired, in ms; null while it has not. */
  late: (ctx: Ctx) => {
    const fired = ctx.state.get("fired");
    return fired === undefined ? null : fired - (ctx.state.get("due") ?? 0);
  },
  alarm: (ctx: Ctx) => ctx.state.put("fired", Date.now()),
  /** `k` dynamic workers of its own at once, through its `ctx.loader` (the forwarding stub). */
  sandboxes: async (ctx: Ctx, k: number) => {
    const replies = await Promise.allSettled(
      Array.from({ length: k }, async (_, i) => {
        const worker = ctx.loader?.get(`sandbox-${i}`, () => ({
          compatibilityDate: "2026-11-01",
          mainModule: "main.js",
          modules: {
            "main.js": `export default { async fetch() {
  await new Promise((r) => setTimeout(r, 1000));
  return new Response("${i}");
} };`,
          },
        }));
        if (!worker) throw new Error("no loader");
        return (await worker.getEntrypoint().fetch("http://sandbox/")).text();
      }),
    );
    const refused = replies.find((r) => r.status === "rejected") as
      | PromiseRejectedResult
      | undefined;
    return {
      k,
      answered: replies.filter((r) => r.status === "fulfilled").length,
      error: refused ? String(refused.reason?.message ?? refused.reason) : null,
    };
  },
  startNap: async (ctx: Ctx, id: string, ms: number) =>
    (await workflowOf(ctx, nap).create({ id, params: { ms } })).id,
  nap: async (ctx: Ctx, id: string) => (await workflowOf(ctx, nap).get(id)).status(),
};

export const server = defineServer(methods, { state, workflows: { nap } });
