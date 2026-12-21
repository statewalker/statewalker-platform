// A test fragment with a Workflow (statewalker/statewalker-root#879), for the hosts' tests of
// fragments' Workflows: `flowsFragment(id)` declares the Workflow "count" (a step, a sleep, a step,
// an event; each step counted in the fragment's own instance through `this.env.server`, so a step
// that ran again shows) and commands that drive it by value, `workflowOf(ctx, Count)`
// (`flowsTokens(id)`): start, status, send (the event), terminate, and the counts.

import {
  command,
  commandToken,
  defineFragment,
  defineServer,
  type FragmentLink,
  type ServerContext,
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

export const flowsTokens = (id: string) => ({
  Start: commandToken<{ id: string; nap: string }, string>(`${id}/start`),
  Status: commandToken<{ id: string }, Json>(`${id}/status`),
  Send: commandToken<{ id: string; value: string }, null>(`${id}/send`),
  Terminate: commandToken<{ id: string }, null>(`${id}/terminate`),
  Counts: commandToken<{ id: string }, Record<string, number>>(`${id}/counts`),
});

/** What a flows fragment stores: the hits of each instance's steps (`hits/<instance>/<step>`). */
const flowsState = { hits: s.map(s.integer({ default: 0 })) };
type FlowsContext = ServerContext<typeof flowsState>;

/** A fragment with a Workflow "count", and commands that drive it by value (`workflowOf`). */
export function flowsFragment(id: string) {
  const server = defineServer(
    {
      start: async (ctx, instance: string, nap: string) =>
        (await workflowOf(ctx, Count).create({ id: instance, params: { nap } })).id,
      status: async (ctx, instance: string) =>
        (await (await workflowOf(ctx, Count).get(instance)).status()) ?? null,
      send: async (ctx, instance: string, value: string) => {
        await (await workflowOf(ctx, Count).get(instance)).sendEvent({
          type: "go",
          payload: value,
        });
        return null;
      },
      terminate: async (ctx, instance: string) => {
        await (await workflowOf(ctx, Count).get(instance)).terminate();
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
  return defineFragment({
    id,
    version: "1.0.0",
    server,
    contributes: (f: FragmentLink<typeof server>) => [
      command(t.Start, async (_s, { id, nap }) => (await f.server.start(id, nap)) as string),
      command(t.Status, async (_s, { id }) => f.server.status(id)),
      command(t.Send, async (_s, { id, value }) => f.server.send(id, value)),
      command(t.Terminate, async (_s, { id }) => f.server.terminate(id)),
      command(t.Counts, async (_s, { id }) => f.server.counts(id)),
    ],
  });
}
