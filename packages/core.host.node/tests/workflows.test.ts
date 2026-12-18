// Fragments' Workflows on the Node host, CellB in process (statewalker/statewalker-root#879): a
// test fragment declares a Workflow, starts it through `ctx.workflows` from its commands and
// follows it to the end; a restart of the host mid-run resumes it from its last completed step;
// another app runtime, or another fragment, reaches none of its instances.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import {
  type Application,
  command,
  commandToken,
  defineFragment,
  defineServer,
  type FragmentLink,
  newCatalog,
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import { localHost } from "../src/index.js";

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

const tokens = (id: string) => ({
  Start: commandToken<{ id: string; nap: string }, string>(`${id}/start`),
  Status: commandToken<{ id: string }, Json>(`${id}/status`),
  Send: commandToken<{ id: string; value: string }, null>(`${id}/send`),
  Terminate: commandToken<{ id: string }, null>(`${id}/terminate`),
  Counts: commandToken<{ id: string }, Record<string, number>>(`${id}/counts`),
});

/** A fragment with a Workflow "count", and commands that drive it through `ctx.workflows`. */
function flowsFragment(id: string) {
  const server = defineServer({
    start: async (ctx, instance: string, nap: string) =>
      (await ctx.workflows?.count?.create({ id: instance, params: { nap } }))?.id,
    status: async (ctx, instance: string) =>
      (await (await ctx.workflows?.count?.get(instance))?.status()) ?? null,
    send: async (ctx, instance: string, value: string) => {
      await (await ctx.workflows?.count?.get(instance))?.sendEvent({ type: "go", payload: value });
      return null;
    },
    terminate: async (ctx, instance: string) => {
      await (await ctx.workflows?.count?.get(instance))?.terminate();
      return null;
    },
    hit: ({ kv }, instance: string, name: string) => {
      const key = `hits/${instance}/${name}`;
      const n = (kv.get<number>(key) ?? 0) + 1;
      kv.put(key, n);
      return n;
    },
    counts: ({ kv }, instance: string) => ({
      one: kv.get<number>(`hits/${instance}/one`) ?? 0,
      two: kv.get<number>(`hits/${instance}/two`) ?? 0,
    }),
  });
  const t = tokens(id);
  return defineFragment({
    id,
    version: "1.0.0",
    bindings: { workflows: [{ name: "count", class: Count }] },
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

const FLOWS = "org.example.flows";
const OTHER = "org.example.other-flows";
const flows = flowsFragment(FLOWS);
const other = flowsFragment(OTHER);
const app: Application = {
  id: "org.example.app.flows",
  version: "1.0.0",
  fragments: [FLOWS, OTHER],
};
const catalog = newCatalog([app], [flows, other]);

const on = (h: ReturnType<typeof localHost>, runtime: string, fragment = FLOWS) => {
  const t = tokens(fragment);
  const run = (c: { id: string }, args: object) => h.api("runtime", runtime, "run", c.id, args);
  return {
    create: () =>
      h.api("runtime", runtime, "create", { id: runtime, owner: "alice", application: app.id }),
    start: (id: string, nap: string) => run(t.Start, { id, nap }),
    status: async (id: string) => ((await run(t.Status, { id })) as Json)?.status as string,
    output: async (id: string) => ((await run(t.Status, { id })) as Json)?.output,
    send: (id: string, value: string) => run(t.Send, { id, value }),
    terminate: (id: string) => run(t.Terminate, { id }),
    counts: (id: string) => run(t.Counts, { id }) as Promise<Record<string, number>>,
  };
};

const until = async (check: () => Promise<boolean>, ms = 20_000) => {
  for (const end = Date.now() + ms; !(await check()) && Date.now() < end; )
    await new Promise((r) => setTimeout(r, 50));
  expect(await check()).toBe(true);
};

test("a fragment starts its Workflow through ctx.workflows and follows it to the end", async () => {
  const h = localHost(catalog);
  try {
    const rt = on(h, "alice/flows");
    await rt.create();
    expect(await rt.start("job-1", "1 second")).toBe("job-1");
    await until(async () => (await rt.counts("job-1")).two === 1);
    expect(await rt.status("job-1")).toBe("waiting"); // for its event
    await rt.send("job-1", "yes");
    await until(async () => (await rt.status("job-1")) === "complete");
    expect(await rt.output("job-1")).toEqual({
      one: 1,
      two: 1,
      go: "yes",
      runtime: "alice/flows",
    });
  } finally {
    await h.close();
  }
}, 60_000);

test("a restart of the host mid-run resumes the instance from its last completed step", async () => {
  const data = mkdtempSync(`${tmpdir()}/workflows-node-`);
  const first = localHost(catalog, { data });
  const rt1 = on(first, "alice/flows");
  await rt1.create();
  await rt1.start("job-2", "3 seconds");
  await until(async () => (await rt1.counts("job-2")).one === 1);
  expect(await rt1.counts("job-2")).toEqual({ one: 1, two: 0 }); // asleep
  await first.close();

  const again = localHost(catalog, { data });
  try {
    const rt2 = on(again, "alice/flows");
    await until(async () => (await rt2.counts("job-2")).two === 1);
    await rt2.send("job-2", "after");
    await until(async () => (await rt2.status("job-2")) === "complete");
    // step one ran once: after the restart its stored result came back
    expect(await rt2.counts("job-2")).toEqual({ one: 1, two: 1 });
    expect(await rt2.output("job-2")).toMatchObject({ one: 1, two: 1, go: "after" });
  } finally {
    await again.close();
  }
}, 60_000);

test("another app runtime, or another fragment, gets or terminates none of its instances", async () => {
  const h = localHost(catalog);
  try {
    const alice = on(h, "alice/flows");
    const bob = on(h, "bob/flows");
    await alice.create();
    await bob.create();
    await alice.start("job-3", "1 hour");
    await until(async () => (await alice.status("job-3")) === "waiting");

    // bob's runtime: the same fragment, the same id, not alice's instance
    await expect(bob.status("job-3")).rejects.toThrow(/not_found/);
    await expect(bob.terminate("job-3")).rejects.toThrow(/not_found/);
    await expect(bob.send("job-3", "x")).rejects.toThrow(/not_found/);
    // another fragment of alice's runtime: its own Workflow, not this one's
    const otherFragment = on(h, "alice/flows", OTHER);
    await expect(otherFragment.status("job-3")).rejects.toThrow(/not_found/);
    await expect(otherFragment.terminate("job-3")).rejects.toThrow(/not_found/);
    expect(await alice.status("job-3")).toBe("waiting");

    // ids are the runtime's own: bob makes his own job-3, alice terminates hers
    expect(await bob.start("job-3", "1 hour")).toBe("job-3");
    await alice.terminate("job-3");
    expect(await alice.status("job-3")).toBe("terminated");
    expect(await bob.status("job-3")).not.toBe("terminated");
  } finally {
    await h.close();
  }
}, 60_000);
