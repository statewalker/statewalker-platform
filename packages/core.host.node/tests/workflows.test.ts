// Fragments' Workflows on the Node host, CellB in process (statewalker/statewalker-root#879): a
// test fragment declares a Workflow, starts it through `ctx.workflows` from its commands and
// follows it to the end; a restart of the host mid-run resumes it from its last completed step;
// another app runtime, or another fragment, reaches none of its instances.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { flowsFragment, flowsTokens } from "@statewalker/core.app-runtime/testing";
import { type Application, newCatalog } from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import { localHost } from "../src/index.js";

// biome-ignore lint/suspicious/noExplicitAny: JSON replies
type Json = any;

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
  const t = flowsTokens(fragment);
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
