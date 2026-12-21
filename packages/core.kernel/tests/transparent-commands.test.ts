// Transparent commands (prototype P5, statewalker-root research
// fragment-declaration-alternatives/09-transparent-commands.md): a command that only forwards to
// the fragment's own adapter is declared with `via(Adapter, method)`, no handler written; it
// still runs in the runtime half, through the adapter, as the caller. A server method answers a
// declared error as data (`failed(code, data)`), since an error crosses RPC without its fields.
// Code runs a command as a typed function (`ctx.command(Token)`, `ctx.commands(api)`), through
// the same registry path as every caller; `isFail` and `settle` give its declared errors typed.

import { describe, expect, test } from "vitest";
import {
  adapter,
  adapterToken,
  CommandFailure,
  type CommandScope,
  type Ctx,
  callOf,
  command,
  commandsOf,
  contribute,
  declaredContributions,
  defineFragment,
  type Failed,
  failed,
  forward,
  isFail,
  isFailed,
  Registry,
  type RuntimeApi,
  via,
  Workspace,
} from "../src/index.js";
import { declare, s } from "../src/schema.js";

const ID = "org.example.hi";
const { command: token, adapter: adapterKey } = declare(ID);

const Count = token("count", {
  title: "Count",
  access: "read",
  input: {},
  output: { count: s.integer() },
});
const Job = token("job", {
  title: "Job",
  input: { job: s.string() },
  output: { status: s.string() },
  errors: { "not-found": s.strict({ job: s.string() }, { description: 'No job "{job}"' }) },
});
const Rename = token("rename", {
  title: "Rename",
  input: { from: s.string(), to: s.string() },
  output: { ok: s.boolean() },
});

interface HiApi {
  count(): Promise<{ count: number }>;
  job(job: string): Promise<{ status: string } | Failed<"not-found", { job: string }>>;
  rename(from: string, to: string, by: string): Promise<{ ok: boolean }>;
}
const Hi = adapterKey<HiApi>("hi");

/** A link recording each instance call: (method, args, caller), answering as a server part. */
function recorder() {
  const calls: [string, unknown[], string | undefined][] = [];
  const link = async (method: string, args: unknown[], caller?: string) => {
    calls.push([method, args, caller]);
    if (method === "count") return { count: 3 };
    if (method === "job")
      return args[0] === "j1" ? { status: "done" } : failed("not-found", { job: String(args[0]) });
    if (method === "rename") return { ok: true };
    return undefined;
  };
  return { calls, link };
}

/** The fragment contributed on a registry, its scope's runtime running the registry's commands
 * as an app runtime does (without its checks: core.app-runtime adds those). */
function assembled(fragment: Parameters<typeof contribute>[1], link = recorder().link) {
  const registry = new Registry();
  const workspace = new Workspace({ id: "t/w", registry, mounts: [] });
  const runtime = {
    run: async (t: { id: string }, args: unknown) => {
      const c = registry.command(t.id);
      if (!c) throw new Error(`No command "${t.id}"`);
      return c.run(args);
    },
  } as unknown as RuntimeApi;
  contribute(registry, fragment, link, { workspace, runtime } as CommandScope);
  /** Runs `id` as `caller` would reach it (the runtime's entry, a view's action). */
  const run = (id: string, args: unknown, caller?: string) => {
    const c = registry.command(id);
    if (!c) throw new Error(`No command "${id}"`);
    return c.run(args, caller);
  };
  return { registry, workspace, run };
}

describe("via: a command that forwards to an adapter, with no handler", () => {
  const fragment = defineFragment({
    id: ID,
    contributes: [
      adapter(Hi, forward("count", "job", "rename")),
      command(Count, via(Hi, "count"), { menu: { menu: "view" } }),
      command(Job, via(Hi, "job"), { args: ({ job }) => [job] }),
      command(Rename, via(Hi, "rename"), {
        args: ({ from, to }, ctx) => [from, to, ctx.caller ?? "runtime"],
      }),
    ],
  });

  test("runs in the runtime half: through the adapter, as the call's caller", async () => {
    const { calls, link } = recorder();
    const { run } = assembled(fragment, link);
    expect(await run(Count.id, {}, "alice")).toEqual({ count: 3 });
    expect(await run(Count.id, {})).toEqual({ count: 3 });
    // without a mapping the method gets the input as its one argument; none when it declares none
    expect(calls).toEqual([
      ["count", [], "alice"],
      ["count", [], undefined],
    ]);
  });

  test("maps the input to the method's arguments, with the call's context", async () => {
    const { calls, link } = recorder();
    const { run } = assembled(fragment, link);
    expect(await run(Rename.id, { from: "a", to: "b" }, "alice")).toEqual({ ok: true });
    expect(calls).toEqual([["rename", ["a", "b", "alice"], "alice"]]);
  });

  test("a declared error the server answered as data fails the command with it", async () => {
    const { run } = assembled(fragment);
    expect(await run(Job.id, { job: "j1" }, "alice")).toEqual({ status: "done" });
    const e = await Promise.resolve(run(Job.id, { job: "nope" }, "alice")).catch((x: Error) => x);
    expect(e).toBeInstanceOf(CommandFailure);
    expect(e).toMatchObject({ command: Job.id, code: "not-found", data: { job: "nope" } });
    expect((e as Error).message).toBe('No job "nope"');
  });

  test("is data: the contribution names the adapter and the method it forwards to", () => {
    const [, count, job] = declaredContributions(fragment) ?? [];
    expect(count).toMatchObject({
      kind: "command",
      id: Count.id,
      via: { adapter: Hi.id, method: "count" },
    });
    expect(job).toMatchObject({ via: { adapter: Hi.id, method: "job" } });
    expect(count).toMatchObject({ menus: [{ menu: "view", command: Count.id, title: "Count" }] });
  });

  test("refuses to forward `then`, and a missing adapter fails as `ctx.get` does", async () => {
    expect(() => via(Hi, "then" as never)).toThrow(/then/);
    const lone = defineFragment({ id: ID, contributes: [command(Count, via(Hi, "count"))] });
    await expect(assembled(lone).run(Count.id, {}, "alice")).rejects.toThrow(/No adapter/);
  });

  test("failed() is plain cloneable data, told apart by isFailed", () => {
    const f = failed("not-found", { job: "x" });
    expect(structuredClone(f)).toEqual(f);
    expect(JSON.parse(JSON.stringify(f))).toEqual(f);
    expect(isFailed(f)).toBe(true);
    expect(isFailed({ code: "not-found" })).toBe(false);
    expect(isFailed(null)).toBe(false);
  });
});

describe("calling a command as a function", () => {
  const Outer = token("outer", {
    title: "Outer",
    input: { job: s.string() },
    output: { status: s.string(), count: s.integer() },
  });
  let seen: { caller?: string } = {};
  const fragment = defineFragment({
    id: ID,
    contributes: [
      adapter(Hi, forward("count", "job", "rename")),
      command(Count, async (ctx) => {
        seen = { ...(ctx.caller ? { caller: ctx.caller } : {}) };
        return ctx.get(Hi).count();
      }),
      command(Job, via(Hi, "job"), { args: ({ job }) => [job] }),
      command(Outer, async (ctx, { job }) => {
        const count = ctx.command(Count);
        const { status } = await ctx.command(Job)({ job });
        return { status, count: (await count()).count };
      }),
    ],
  });

  test("ctx.command(Token) runs it as the caller, through the registry", async () => {
    const { calls, link } = recorder();
    const { run } = assembled(fragment, link);
    expect(await run(Outer.id, { job: "j1" }, "alice")).toEqual({ status: "done", count: 3 });
    expect(seen).toEqual({ caller: "alice" });
    expect(calls.map(([m, , caller]) => [m, caller])).toEqual([
      ["job", "alice"],
      ["count", "alice"],
    ]);
  });

  test("a nested failure reaches the outer command as the inner one's CommandFailure", async () => {
    const { run } = assembled(fragment);
    const e = await Promise.resolve(run(Outer.id, { job: "nope" }, "alice")).catch((x) => x);
    // here, with no runtime checks, as thrown; core.app-runtime maps it by the nested rule
    expect(isFail(e, Job, "not-found")).toBe(true);
    expect(isFail(e, Outer)).toBe(false);
  });

  test("isFail tells a token's failure by command and code", () => {
    const e = new CommandFailure(Job.id, { code: "not-found", message: "m", data: { job: "x" } });
    expect(isFail(e, Job)).toBe(true);
    expect(isFail(e, Job, "not-found")).toBe(true);
    expect(isFail(e, Job, "internal")).toBe(false);
    expect(isFail(e, Count)).toBe(false);
    expect(isFail(new Error("x"), Job)).toBe(false);
    // a failure another copy of the kernel made (a fragment's bundle) is told by its shape
    const copy = Object.assign(new Error("m"), {
      name: "CommandFailure",
      command: Job.id,
      code: "not-found",
    });
    expect(isFail(copy, Job, "not-found")).toBe(true);
  });

  test("settle answers the wire's shape: `{ value }` or `{ error: { code, message, data } }`", async () => {
    const { workspace, registry } = assembled(fragment);
    const runtime = {
      run: (t: { id: string }, a: unknown) => registry.command(t.id)?.run(a, "alice"),
    } as unknown as RuntimeApi;
    const job = callOf(runtime, Job);
    expect(await job.settle({ job: "j1" })).toEqual({ value: { status: "done" } });
    expect(await job.settle({ job: "nope" })).toEqual({
      error: { code: "not-found", message: 'No job "nope"', data: { job: "nope" } },
    });
    // a refusal or a bug is not a command's failure: it is thrown, as by the call itself
    const broken = callOf({ run: async () => Promise.reject(new TypeError("bug")) } as never, Job);
    await expect(broken.settle({ job: "j1" })).rejects.toThrow(TypeError);
    expect(workspace).toBeDefined();
  });

  test("commandsOf(runtime, api) gives a fragment's commands as functions, by name", async () => {
    const { registry } = assembled(fragment);
    const runtime = {
      run: (t: { id: string }, a: unknown) => registry.command(t.id)?.run(a, "alice"),
    } as unknown as RuntimeApi;
    const api = { ID, Count, Job, Hi, MAX: 3 };
    const hi = commandsOf(runtime, api);
    expect(Object.keys(hi).sort()).toEqual(["count", "job"]);
    expect(hi.count.id).toBe(Count.id);
    expect(await hi.count()).toEqual({ count: 3 });
    expect(await hi.job({ job: "j1" })).toEqual({ status: "done" });
    expect(Object.isFrozen(hi)).toBe(true);
    expect((hi as Record<string, unknown>).then).toBeUndefined();
  });

  test("ctx.commands(api) is the same, as the call's caller", async () => {
    const Both = token("both", { title: "Both", input: {}, output: { n: s.integer() } });
    const withBoth = defineFragment({
      id: ID,
      contributes: [
        adapter(Hi, forward("count", "job", "rename")),
        command(Count, via(Hi, "count")),
        command(Both, async (ctx: Ctx) => {
          const hi = ctx.commands({ Count });
          return { n: (await hi.count()).count };
        }),
      ],
    });
    const { calls, link } = recorder();
    const { run } = assembled(withBoth, link);
    expect(await run(Both.id, {}, "bob")).toEqual({ n: 3 });
    expect(calls).toEqual([["count", [], "bob"]]);
  });

  test("two tokens of one name in an api are refused", () => {
    const runtime = { run: async () => undefined } as unknown as RuntimeApi;
    expect(() => commandsOf(runtime, { Count, count: Job })).toThrow(/count/);
  });
});

void adapterToken;
