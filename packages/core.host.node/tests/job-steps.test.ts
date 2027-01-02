// A job's steps in the app runtime (statewalker/statewalker-root#882): a fragment's Workflow
// started as a job reaches the fragment's runtime half through `this.env.runtime(method, ...)`,
// the fragment's `steps`, run on the workspace the runtime has assembled, told which job and
// starter they serve; across a host restart mid-run too. A member's job's steps act as them
// (their access, their path rules), and once they are no longer a member the next step is
// refused; a job of the runtime's own acts as the runtime. A Workflow not started as a job has no
// `env.runtime`, and the runtime refuses a step of a job it does not hold, of another fragment,
// or that has ended.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import {
  Access,
  type Application,
  adapter,
  adapterToken,
  command,
  commandToken,
  defineFragment,
  defineServer,
  newCatalog,
  type Remote,
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
  workflowOf,
} from "@statewalker/core.sdk";
import { mayConnect } from "@statewalker/core.sdk/access";
import { asAgent, withConnections } from "@statewalker/core.sdk/access/tokens";
import { s } from "@statewalker/core.sdk/schema";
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

/** Who its steps act as, before and after an event "go". */
class Who extends WorkflowEntrypoint<{ uri: string }> {
  async run(event: WorkflowEvent<{ uri: string }>, step: WorkflowStep) {
    const runtime = this.env.runtime;
    if (!runtime) return null;
    const before = await step.do("before", NO_RETRY, () => runtime("who", event.payload.uri));
    await step.waitForEvent("go", { type: "go", timeout: "1 hour" });
    const after = await step.do("after", NO_RETRY, () => runtime("who", event.payload.uri));
    return { before, after };
  }
}

/** One step that hands out its handle. */
class Leak extends WorkflowEntrypoint {
  async run(_event: WorkflowEvent<unknown>, step: WorkflowStep) {
    const runtime = this.env.runtime;
    return runtime ? step.do("leak", NO_RETRY, () => runtime("leak")) : null;
  }
}

class Plain extends WorkflowEntrypoint {
  async run() {
    return { runtime: typeof this.env.runtime };
  }
}

/** The test's Workflows by the names its commands give (`Status`). */
const FLOWS = { twice: Twice, plain: Plain, who: Who, leak: Leak };

const server = defineServer(
  {
    start: async ({ jobs }, nap: string) => jobs?.start(Twice, { title: "Twice", params: { nap } }),
    plain: async (ctx) => (await workflowOf(ctx, Plain).create()).id,
    who: async ({ jobs }, uri: string) => jobs?.start(Who, { title: "Who", params: { uri } }),
    leak: async ({ jobs }) => jobs?.start(Leak, { title: "Leak" }),
    go: async (ctx, id: string) => {
      await (await workflowOf(ctx, Who).get(id)).sendEvent({ type: "go" });
      return null;
    },
    status: async (ctx, name: keyof typeof FLOWS, id: string) =>
      (await (await workflowOf(ctx, FLOWS[name]).get(id)).status()) ?? null,
  },
  { workflows: FLOWS },
);

const t = {
  Start: commandToken(`${ID}/start`, {
    title: "Start",
    access: "read",
    input: s.json<{ nap: string }>({ type: "object" }),
    output: s.json<string>({}),
  }),
  Plain: commandToken(`${ID}/plain`, {
    title: "Plain",
    input: s.json<Record<string, never>>({ type: "object" }),
    output: s.json<string>({}),
  }),
  Status: commandToken(`${ID}/status`, {
    title: "Status",
    input: s.json<{ name: string; id: string }>({ type: "object" }),
    output: s.json<Json>({}),
  }),
  Who: commandToken(`${ID}/who`, {
    title: "Who",
    access: "read",
    expose: ["agent"],
    input: s.json<{ uri: string }>({ type: "object" }),
    output: s.json<string>({}),
  }),
  Go: commandToken(`${ID}/go`, {
    title: "Go",
    input: s.json<{ id: string }>({ type: "object" }),
    output: s.json<null>({}),
  }),
  Leak: commandToken(`${ID}/leak`, {
    title: "Leak",
    access: "read",
    input: s.json<Record<string, never>>({ type: "object" }),
    output: s.json<string>({}),
  }),
};

/** The fragment's gateway: its server part as the call's caller, and as the runtime. */
interface StepsApi {
  caller: Remote<typeof server>;
  runtime: Remote<typeof server>;
}
const Steps = adapterToken<StepsApi>(`${ID}/server`);

const fragment = defineFragment({
  id: ID,
  server,
  steps: {
    note: ({ workspace, job }, name: string) => {
      const list = seen.get(job.id) ?? [];
      list.push({ name, starter: job.starter, workspace: workspace.id });
      seen.set(job.id, list);
      return `${name} in ${workspace.id}`;
    },
    /** Its handle (a step that gives it away: it must be dead once the step ends), and whether a
     * command run for it is refused. */
    leak: async ({ workspace, caller }) => {
      let command: string;
      try {
        command = String(
          await workspace
            .require(Access)
            .run?.(t.Status, { name: "who", id: "x" }, { caller }, async () => "ran"),
        );
      } catch (e) {
        command = `refused: ${(e as Error).message}`;
      }
      return { caller: caller ?? null, command };
    },
    /** Who the step acts as, and what they may do at `resource://<uri>` (a path: a command naming
     * a URI hidden from its caller is refused at the entry). */
    who: ({ workspace, runtime, caller, job }, uri: string) => {
      const { user = null, agent } = caller ? runtime.principal({ caller }) : {};
      return {
        starter: job.starter,
        user,
        access: caller ? workspace.require(Access).of({ caller })(`resource://${uri}`) : "runtime",
        ...(agent ? { connections: ["shop", "wiki"].filter((id) => mayConnect(agent, id)) } : {}),
      };
    },
  },
  contributes: [
    // the server part as the caller (a job of theirs), and as the runtime
    adapter<StepsApi, typeof server>(Steps, (f) => ({
      caller: f.server,
      runtime: f.asRuntime().server,
    })),
    command(t.Start, async (ctx, { nap }) => (await ctx.get(Steps).caller.start(nap)) ?? ""),
    command(t.Plain, async (ctx) => (await ctx.get(Steps).runtime.plain()) ?? ""),
    command(t.Status, async (ctx, { name, id }) =>
      ctx.get(Steps).runtime.status(name as keyof typeof FLOWS, id),
    ),
    command(t.Who, async (ctx, { uri }) => (await ctx.get(Steps).caller.who(uri)) ?? ""),
    command(t.Go, async (ctx, { id }) => ctx.get(Steps).runtime.go(id)),
    command(t.Leak, async (ctx) => (await ctx.get(Steps).caller.leak()) ?? ""),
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
    run: (c: { id: string }, args: object) => run(c, args) as Promise<Json>,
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

/** A command run through the edge as `user` (signed in by the development issuer). */
async function runAs(
  h: ReturnType<typeof localHost>,
  user: string,
  id: string,
  args: object,
  as = (token: string) => token,
) {
  const token = as(await h.login(user));
  const res = await h.fetch(
    new Request("http://local/api/runtime/run", {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: RT, args: [id, args] }),
    }),
  );
  const body = (await res.json()) as {
    value?: Json;
    error?: { code: string; message: string; data?: unknown };
  };
  if (res.status !== 200) throw new Error(`${res.status} ${body.error?.message}`);
  return body.value;
}

test("a member's job's steps act as them: their path rules, their user", async () => {
  const h = localHost(catalog);
  try {
    const rt = on(h);
    await rt.create();
    await h.api("runtime", RT, "share", "bob", "editor");
    await h.api("runtime", RT, "setRules", [
      { path: "resource://w/secret", mode: "hidden", user: "bob" },
    ]);
    const job = (await runAs(h, "bob", t.Who.id, { uri: "w/secret/a.txt" })) as string;
    await until(async () => (await rt.status("who", job))?.status === "waiting");
    await rt.run(t.Go, { id: job });
    await until(async () => (await rt.status("who", job))?.status === "complete");
    const bob = { starter: "bob", user: "bob", access: "hidden" };
    expect((await rt.status("who", job)).output).toEqual({ before: bob, after: bob });
    // a job of the runtime's own acts as the runtime
    const own = (await rt.run(t.Who, { uri: "w/secret/a.txt" })) as string;
    await until(async () => (await rt.status("who", own))?.status === "waiting");
    await rt.run(t.Go, { id: own });
    await until(async () => (await rt.status("who", own))?.status === "complete");
    expect((await rt.status("who", own)).output.after).toEqual({
      starter: "",
      user: null,
      access: "runtime",
    });
  } finally {
    await h.close();
  }
}, 60_000);

test("a starter no longer a member: the next step of their job is refused", async () => {
  const h = localHost(catalog);
  try {
    const rt = on(h);
    await rt.create();
    await h.api("runtime", RT, "share", "bob", "editor");
    const job = (await runAs(h, "bob", t.Who.id, { uri: "w/a.txt" })) as string;
    await until(async () => (await rt.status("who", job))?.status === "waiting");
    await h.api("runtime", RT, "share", "bob", null);
    await rt.run(t.Go, { id: job });
    await until(async () => (await rt.status("who", job))?.status === "errored");
    expect(JSON.stringify((await rt.status("who", job)).error)).toMatch(/not a member/);
  } finally {
    await h.close();
  }
}, 60_000);

test("a step's handle is no token: refused for a command in its step, and dead once it ends", async () => {
  const h = localHost(catalog);
  try {
    const rt = on(h);
    await rt.create();
    await h.api("runtime", RT, "share", "bob", "editor");
    const job = (await runAs(h, "bob", t.Leak.id, {})) as string;
    await until(async () => (await rt.status("leak", job))?.status === "complete");
    const { caller, command } = (await rt.status("leak", job)).output;
    expect(caller).toMatch(/^job-step:/);
    // a command run for it inside its step: refused (it is no token)
    expect(command).toMatch(/^refused: /);
    // presented to the edge after its step: refused as no token
    const res = await h.fetch(
      new Request("http://local/api/runtime/describe", {
        method: "POST",
        headers: { authorization: `Bearer ${caller}` },
        body: JSON.stringify({ name: RT, args: [] }),
      }),
    );
    expect(res.status).toBe(401);
  } finally {
    await h.close();
  }
}, 60_000);

test("a job an agent started has the connections its conversation had, and no others", async () => {
  const h = localHost(catalog);
  try {
    const rt = on(h);
    await rt.create();
    const as = (token: string) => withConnections(asAgent(token, "assistant"), ["shop"]);
    const job = (await runAs(h, "alice", t.Who.id, { uri: "w/a.txt" }, as)) as string;
    await until(async () => (await rt.status("who", job))?.status === "waiting");
    await rt.run(t.Go, { id: job });
    await until(async () => (await rt.status("who", job))?.status === "complete");
    expect((await rt.status("who", job)).output.after).toMatchObject({
      user: "alice",
      connections: ["shop"],
    });
  } finally {
    await h.close();
  }
}, 60_000);
