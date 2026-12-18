// A job's steps in the app runtime (statewalker/statewalker-root#882): a fragment's Workflow
// started as a job reaches the fragment's runtime half through `this.env.runtime(method, ...)`,
// the fragment's `steps`, run on the workspace the runtime has assembled, as the runtime's own
// work, told which job and starter they serve; across a host restart mid-run too. A Workflow not
// started as a job has no `env.runtime`, and the runtime refuses a step of a job it does not
// hold, of another fragment, or that has ended.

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

// biome-ignore lint/suspicious/noExplicitAny: JSON replies
type Json = any;

const ID = "org.example.steps";
const NO_RETRY = { retries: { limit: 0, delay: 0 } } as const;

/** What the runtime steps saw, by job: kept in the process, as a host restart keeps it. */
const seen = new Map<string, Json[]>();

class Twice extends WorkflowEntrypoint<{ nap: string }> {
  async run(event: WorkflowEvent<{ nap: string }>, step: WorkflowStep) {
    const runtime = this.env.runtime;
    if (!runtime) return { runtime: false };
    const one = await step.do("one", NO_RETRY, () => runtime("note", "one"));
    await step.sleep("nap", event.payload.nap as "1 second");
    const two = await step.do("two", NO_RETRY, () => runtime("note", "two"));
    return { one, two };
  }
}

class Plain extends WorkflowEntrypoint {
  async run() {
    return { runtime: typeof this.env.runtime };
  }
}

const server = defineServer({
  start: async ({ jobs }, nap: string) => jobs?.start("twice", { title: "Twice", params: { nap } }),
  plain: async ({ workflows }) => (await workflows?.plain?.create())?.id,
  status: async ({ workflows }, name: string, id: string) =>
    (await (await workflows?.[name]?.get(id))?.status()) ?? null,
});

const t = {
  Start: commandToken<{ nap: string }, string>(`${ID}/start`, { access: "read" }),
  Plain: commandToken<Record<string, never>, string>(`${ID}/plain`),
  Status: commandToken<{ name: string; id: string }, Json>(`${ID}/status`),
};

const fragment = defineFragment({
  id: ID,
  version: "1.0.0",
  server,
  bindings: {
    workflows: [
      { name: "twice", class: Twice },
      { name: "plain", class: Plain },
    ],
  },
  steps: {
    note: ({ workspace, job }, name: string) => {
      const list = seen.get(job.id) ?? [];
      list.push({ name, starter: job.starter, workspace: workspace.id });
      seen.set(job.id, list);
      return `${name} in ${workspace.id}`;
    },
  },
  contributes: (f: FragmentLink<typeof server>) => [
    command(t.Start, async (scope, { nap }) => (await f.for(scope.caller).server.start(nap)) ?? ""),
    command(t.Plain, async () => (await f.server.plain()) ?? ""),
    command(t.Status, async (_s, { name, id }) => f.server.status(name, id)),
  ],
});

const app: Application = { id: "org.example.app.steps", version: "1.0.0", fragments: [ID] };
const catalog = newCatalog([app], [fragment]);
const RT = "alice/steps";

const on = (h: ReturnType<typeof localHost>) => {
  const run = (c: { id: string }, args: object) => h.api("runtime", RT, "run", c.id, args);
  return {
    create: () => h.api("runtime", RT, "create", { id: RT, owner: "alice", application: app.id }),
    start: (nap: string) => run(t.Start, { nap }) as Promise<string>,
    plain: () => run(t.Plain, {}) as Promise<string>,
    status: (name: string, id: string) => run(t.Status, { name, id }) as Promise<Json>,
  };
};

const until = async (check: () => Promise<boolean>, ms = 20_000) => {
  for (const end = Date.now() + ms; !(await check()) && Date.now() < end; )
    await new Promise((r) => setTimeout(r, 50));
  expect(await check()).toBe(true);
};

test("a job's steps run the fragment's runtime steps, as the runtime's work, told their job", async () => {
  const h = localHost(catalog);
  try {
    const rt = on(h);
    await rt.create();
    const job = await rt.start("1 second");
    await until(async () => (await rt.status("twice", job))?.status === "complete");
    expect((await rt.status("twice", job)).output).toEqual({
      one: `one in ${RT}`,
      two: `two in ${RT}`,
    });
    // the runtime's own work, for the job's starter: the runtime is alice's, the call the host's
    expect(seen.get(job)).toEqual([
      { name: "one", starter: "", workspace: RT },
      { name: "two", starter: "", workspace: RT },
    ]);
  } finally {
    await h.close();
  }
}, 60_000);

test("a restart mid-run: the next step reaches the runtime again, the one done does not run again", async () => {
  const data = mkdtempSync(`${tmpdir()}/job-steps-node-`);
  const first = localHost(catalog, { data });
  const rt1 = on(first);
  await rt1.create();
  const job = await rt1.start("3 seconds");
  await until(async () => (seen.get(job)?.length ?? 0) === 1);
  await first.close();

  const again = localHost(catalog, { data });
  try {
    const rt2 = on(again);
    await until(async () => (await rt2.status("twice", job))?.status === "complete");
    expect(seen.get(job)?.map((s) => s.name)).toEqual(["one", "two"]);
  } finally {
    await again.close();
  }
}, 60_000);

test("a Workflow not started as a job has no runtime steps", async () => {
  const h = localHost(catalog);
  try {
    const rt = on(h);
    await rt.create();
    const id = await rt.plain();
    await until(async () => (await rt.status("plain", id))?.status === "complete");
    expect((await rt.status("plain", id)).output).toEqual({ runtime: "undefined" });
  } finally {
    await h.close();
  }
}, 60_000);

test("the runtime refuses a step of a job it does not hold, of another fragment, or ended", async () => {
  const h = localHost(catalog);
  try {
    const rt = on(h);
    await rt.create();
    const step = (fragmentId: string, id: string) =>
      h.api("runtime", RT, "jobStep", fragmentId, id, "note", ["x"]);
    await expect(step(ID, "no-such-job")).rejects.toThrow(/no job/i);
    const job = await rt.start("1 second");
    await expect(step("org.example.other", job)).rejects.toThrow(/no job/i);
    await until(async () => (await rt.status("twice", job))?.status === "complete");
    await until(async () => {
      try {
        await step(ID, job);
        return false;
      } catch (e) {
        return /ended/.test(String(e));
      }
    });
  } finally {
    await h.close();
  }
}, 60_000);
