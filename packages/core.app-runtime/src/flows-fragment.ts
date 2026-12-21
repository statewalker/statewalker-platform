// A test fragment with a Workflow (statewalker/statewalker-root#879), for the hosts' tests of
// fragments' Workflows: `flowsFragment(id)` declares the Workflow "count" (a step, a sleep, a step,
// an event; each step counted in the fragment's own instance through `this.env.server`, so a step
// that ran again shows) and commands that drive it by value, `workflowOf(ctx, Count)`
// (`flowsTokens(id)`): start, status, send (the event), terminate, and the counts.

import {
  adapter,
  adapterToken,
  command,
  commandToken,
  defineFragment,
  defineServer,
  type Failed,
  failed,
  forward,
  isFailed,
  type ServerContext,
  via,
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
  workflowOf,
} from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";

/** A step, a sleep, a step, an event; each step counted in the fragment's own instance. */
class Count extends WorkflowEntrypoint<{ nap: string }> {
  async run(event: WorkflowEvent<{ nap: string }>, step: WorkflowStep) {
    const one = await step.do("one", () => this.env.server("hit", event.instanceId, "one"));
    await step.sleep("nap", event.payload.nap as "1 second");
    const two = await step.do("two", () => this.env.server("hit", event.instanceId, "two"));
    const go = await step.waitForEvent<string>("go", { type: "go", timeout: "1 hour" });
    return { one, two, go: go.payload, runtime: this.env.appRuntime };
  }
}

// biome-ignore lint/suspicious/noExplicitAny: JSON replies
type Json = any;

/** No instance of that id in this fragment's Workflow, for this app runtime. */
const NotFound = s.object(
  { id: s.string() },
  { description: 'Workflow instance "{id}": not_found' },
);
const errors = { "not-found": NotFound };

export const flowsTokens = (id: string) => ({
  Start: commandToken(`${id}/start`, {
    title: "Start",
    input: s.json<{ id: string; nap: string }>({ type: "object" }),
    output: s.json<string>({}),
  }),
  Status: commandToken(`${id}/status`, {
    title: "Status",
    errors,
    input: s.json<{ id: string }>({ type: "object" }),
    output: s.json<Json>({}),
  }),
  Send: commandToken(`${id}/send`, {
    title: "Send",
    errors,
    input: s.json<{ id: string; value: string }>({ type: "object" }),
    output: s.json<null>({}),
  }),
  Terminate: commandToken(`${id}/terminate`, {
    title: "Terminate",
    errors,
    input: s.json<{ id: string }>({ type: "object" }),
    output: s.json<null>({}),
  }),
  Counts: commandToken(`${id}/counts`, {
    title: "Counts",
    input: s.json<{ id: string }>({ type: "object" }),
    output: s.json<Record<string, number>>({ type: "object" }),
  }),
});

/** The flows fragment's gateway to its server part. */
interface FlowsApi {
  start(instance: string, nap: string): Promise<string>;
  status(instance: string): Promise<{ status: string } | null | NoInstance>;
  send(instance: string, value: string): Promise<null | NoInstance>;
  terminate(instance: string): Promise<null | NoInstance>;
  counts(instance: string): Promise<Record<string, number>>;
}

type NoInstance = Failed<"not-found", { id: string }>;

/** The instance `id` of the Workflow, or the declared error "not-found" as data (an error crossing
 * RPC keeps none of its fields). */
async function instanceOf(ctx: ServerContext, id: string) {
  try {
    return await workflowOf(ctx, Count).get(id);
  } catch (e) {
    if (String((e as Error)?.message ?? e).includes("not_found"))
      return failed("not-found", { id });
    throw e;
  }
}

/** What a flows fragment stores: the hits of each instance's steps (`hits/<instance>/<step>`). */
const flowsState = { hits: s.map(s.integer({ default: 0 })) };
type FlowsContext = ServerContext<typeof flowsState>;

/** A fragment with a Workflow "count", and commands that drive it by value (`workflowOf`). */
export function flowsFragment(id: string) {
  const server = defineServer(
    {
      start: async (ctx, instance: string, nap: string) =>
        (await workflowOf(ctx, Count).create({ id: instance, params: { nap } })).id,
      status: async (ctx, instance: string) => {
        const found = await instanceOf(ctx, instance);
        return isFailed(found) ? found : ((await found.status()) ?? null);
      },
      send: async (ctx, instance: string, value: string) => {
        const found = await instanceOf(ctx, instance);
        if (isFailed(found)) return found;
        await found.sendEvent({ type: "go", payload: value });
        return null;
      },
      terminate: async (ctx, instance: string) => {
        const found = await instanceOf(ctx, instance);
        if (isFailed(found)) return found;
        await found.terminate();
        return null;
      },
      hit: ({ state }: FlowsContext, instance: string, name: string) => {
        const hits = state.map("hits");
        const n = hits.get(`${instance}/${name}`) + 1;
        hits.put(`${instance}/${name}`, n);
        return n;
      },
      counts: ({ state }: FlowsContext, instance: string) => ({
        one: state.map("hits").get(`${instance}/one`),
        two: state.map("hits").get(`${instance}/two`),
      }),
    },
    { state: flowsState, workflows: { count: Count } },
  );
  const t = flowsTokens(id);
  const Flows = adapterToken<FlowsApi>(`${id}/flows`);
  return defineFragment({
    id,
    server,
    contributes: [
      adapter(Flows, forward("start", "status", "send", "terminate", "counts")),
      command(t.Start, via(Flows, "start"), { args: ({ id, nap }) => [id, nap] }),
      command(t.Status, via(Flows, "status"), { args: ({ id }) => [id] }),
      command(t.Send, via(Flows, "send"), { args: ({ id, value }) => [id, value] }),
      command(t.Terminate, via(Flows, "terminate"), { args: ({ id }) => [id] }),
      command(t.Counts, via(Flows, "counts"), { args: ({ id }) => [id] }),
    ],
  });
}
