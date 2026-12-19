// The engine of an app runtime in the fragment's instance (statewalker-root#785): statewalker-fsm's
// engine over the instance's storage, its alarm and its lock, called through the server half as
// the app runtime calls it, by the caller's level. The tests of the stand-in it replaced (#783)
// run on it unchanged in what they check, and a run that sleeps wakes its evicted instance.

import type { Kv, Principal, ServerContext } from "@statewalker/core.kernel";
import type { Act } from "@statewalker/fsm.process";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, test } from "vitest";
import { grants } from "../src/engine.js";
import { server } from "../src/server.js";

test("levels map onto the engine's acts: read reads, write starts, answers and cancels its own, admin all", () => {
  const level = { alice: "admin", bob: "write", carol: "read" } as const;
  const can = (who: string, act: Act, owner?: string) =>
    grants(level[who as keyof typeof level], act, who, owner);
  expect(can("carol", "run.read", "bob")).toBe(true);
  expect(can("carol", "process.start")).toBe(false);
  expect(can("carol", "run.cancel", "bob")).toBe(false);
  expect(can("bob", "process.start")).toBe(true);
  expect(can("bob", "run.answer", "bob")).toBe(true);
  // a request is addressed to its run's owner: another writer's is not bob's to answer (#788)
  expect(can("bob", "run.answer", "alice")).toBe(false);
  expect(can("carol", "run.answer", "carol")).toBe(false);
  expect(can("alice", "run.answer", "bob")).toBe(true);
  expect(can("bob", "run.cancel", "bob")).toBe(true);
  expect(can("bob", "run.cancel", "alice")).toBe(false);
  expect(can("bob", "run.terminate", "bob")).toBe(false);
  expect(can("bob", "process.publish")).toBe(false);
  for (const act of ["process.publish", "run.debug", "run.terminate", "run.cancel"] as Act[])
    expect(can("alice", act, "bob"), act).toBe(true);
  expect(can("dave", "run.read", "bob")).toBe(false);
});

/** An instance's storage, kept across evictions (its kv, its `sqlite` storage, its alarm), and
 * the instance awake over it, if one is. */
type Disk = {
  store: Map<string, unknown>;
  files: MemFilesApi;
  alarm: { at?: number; timer?: ReturnType<typeof setTimeout> };
  awake?: ServerContext;
};
const disk = (): Disk => ({ store: new Map(), files: new MemFilesApi(), alarm: {} });

/** The host evicts the instance: its next call, or its alarm, wakes a new one. */
const evict = (d: Disk) => {
  delete d.awake;
};

/** The server half as the app runtime calls it, on an instance over `d` (a new instance of the
 * same storage after an eviction: `instance(d)` again). */
function instance(d = disk()) {
  const kv: Kv = {
    get: <T>(key: string) => d.store.get(key) as T | undefined,
    put: (key, value) => void d.store.set(key, structuredClone(value)),
    delete: (key) => void d.store.delete(key),
    list: (prefix = "") => [...d.store].filter(([k]) => k.startsWith(prefix)),
  };
  const ctx: ServerContext = {
    kv,
    // the engine keeps nothing in SQL tables of its own
    storage: {
      sql: {
        exec: () => {
          throw new Error("no SQL storage in this test");
        },
      },
      transaction: (closure) => closure(),
    },
    appRuntime: "alice/processes",
    // one engine in one instance: no other instance to reach
    instances: new Proxy({} as ServerContext["instances"], {
      get: () => {
        throw new Error("no other instance in this test");
      },
    }),
    envelope: { appRuntime: "alice/processes" },
    access: { check: async (uris) => Object.fromEntries(uris.map((u) => [u, "admin" as const])) },
    files: async () => d.files,
    // no events and no watcher: this instance stands alone
    emit: () => {},
    watch: async () => undefined,
    // the host's alarm, as a Durable Object's: when it comes, the instance awake over the storage,
    // or a new one, runs the server's `alarm`
    alarm: {
      set: (at) => {
        clearTimeout(d.alarm.timer);
        d.alarm.at = at;
        d.alarm.timer = setTimeout(
          () => {
            delete d.alarm.at;
            void server.alarm(d.awake ?? instance(d).ctx);
          },
          Math.max(at - Date.now(), 0),
        );
      },
      delete: () => {
        clearTimeout(d.alarm.timer);
        delete d.alarm.at;
      },
    },
  };
  d.awake = ctx;
  type S = typeof server;
  const call = <K extends keyof S>(
    method: K,
    ...args: Parameters<S[K]> extends [unknown, ...infer A] ? A : never
  ) =>
    // biome-ignore lint/suspicious/noExplicitAny: the method's own parameters, checked above
    (server[method] as any)(ctx, ...args) as ReturnType<S[K]>;
  return { call, ctx, disk: d };
}

const bob: Principal = { user: "bob", level: "write" };
const alice: Principal = { user: "alice", level: "admin" };

test("a process names its required parameters, and a start without one is refused", async () => {
  const { call } = instance();
  const review = (await call("processes", bob)).find((p) => p.name === "review");
  expect(review).toMatchObject({ parameters: ["title"], required: ["title"] });
  await expect(call("start", bob, "review", {})).rejects.toThrow(/title/);
  await expect(call("start", bob, "review", { title: "  " })).rejects.toThrow(/title/);
  expect(await call("runs", bob)).toEqual([]);
  expect(await call("start", bob, "review", { title: "Q4" })).toMatchObject({
    run: "r0001",
    status: "running",
  });
  // greet's name is optional
  expect((await call("start", bob, "greet", {})).status).toBe("completed");
}, 30_000);

test("a request answered or declined with a reason ends the run; an ended run has none", async () => {
  const { call } = instance();
  const a = await call("start", bob, "review", { title: "Q4" });
  const open = await call("run", bob, a.run);
  expect(open.instances[0]?.path).toEqual(["review", "Approve"]);
  expect(open.requests).toEqual([
    expect.objectContaining({ key: "approved", kind: "approval", message: "Approve this?" }),
  ]);
  expect(await call("answer", bob, a.run, "approved", true)).toMatchObject({
    status: "completed",
    live: false,
  });
  expect((await call("run", bob, a.run)).requests).toEqual([]);
  await expect(call("answer", bob, a.run, "approved", true)).rejects.toThrow(/No request/);

  const b = await call("start", bob, "review", { title: "Q1" });
  await expect(call("decline", bob, b.run, "approved", " ")).rejects.toThrow(/reason/);
  expect(await call("decline", bob, b.run, "approved", "Not mine")).toMatchObject({
    status: "completed",
  });
  expect((await call("run", bob, b.run)).run).toMatchObject({ live: false });
}, 30_000);

test("terminate is an owner's (admin) act: a writer may not, even on its own run", async () => {
  const { call } = instance();
  const run = await call("start", bob, "review", { title: "Q4" });
  await expect(call("terminate", bob, run.run)).rejects.toThrow(/terminate/);
  expect(await call("terminate", alice, run.run)).toMatchObject({
    status: "terminated",
    live: false,
  });
  expect((await call("run", bob, run.run)).requests).toEqual([]);
  // an ended run stays as it ended
  expect((await call("terminate", alice, run.run)).status).toBe("terminated");
  expect((await call("cancel", bob, run.run)).status).toBe("terminated");
}, 30_000);

test("a call's level is its own: another call of the same user, at another level, does not change it (#336)", async () => {
  const { call } = instance();
  const run = await call("start", bob, "review", { title: "Q4" });
  // bob's stale panel reads as admin while bob, a writer now, terminates
  const stale: Principal = { user: "bob", level: "admin" };
  const [terminated] = await Promise.allSettled([
    call("terminate", bob, run.run),
    call("run", stale, run.run),
  ]);
  expect(terminated.status).toBe("rejected");
  expect((await call("run", bob, run.run)).run).toMatchObject({ live: true });
}, 30_000);

test("a writer cancels their own run, not another's", async () => {
  const { call } = instance();
  const alices = await call("start", alice, "review", { title: "A" });
  await expect(call("cancel", bob, alices.run)).rejects.toThrow(/cancel/);
  const bobs = await call("start", bob, "review", { title: "B" });
  expect(await call("cancel", bob, bobs.run)).toMatchObject({ status: "cancelled", live: false });
}, 30_000);

test("the runs left running are resumed by the next instance, and their requests answered", async () => {
  const first = instance();
  const run = await first.call("start", bob, "review", { title: "Q4" });
  // evicted: a new instance over the same storage
  const next = instance(first.disk);
  expect((await next.call("runs", bob)).map((r) => [r.run, r.status, r.live])).toEqual([
    [run.run, "running", true],
  ]);
  expect(await next.call("answer", bob, run.run, "approved", false)).toMatchObject({
    status: "completed",
  });
}, 30_000);

test("a run that sleeps wakes its evicted instance with the instance's alarm, and ends", async () => {
  const first = instance();
  const run = await first.call("start", bob, "nap", {});
  expect(run.status).toBe("running");
  const due = first.disk.alarm.at ?? 0;
  expect(due).toBeGreaterThan(Date.now());
  evict(first.disk);
  // the alarm comes: the host wakes a new instance over the storage, whose engine fires the timer
  await new Promise((resolve) => setTimeout(resolve, due - Date.now() + 300));
  const woken = first.disk.awake;
  expect(woken).toBeDefined();
  expect(woken).not.toBe(first.ctx);
  const until = Date.now() + 10_000;
  while (Date.now() < until && (await server.run(woken as ServerContext, bob, run.run)).run.live)
    await new Promise((resolve) => setTimeout(resolve, 50));
  expect((await server.run(woken as ServerContext, bob, run.run)).run).toMatchObject({
    status: "completed",
    live: false,
  });
  expect(first.disk.alarm.at).toBeUndefined();
}, 30_000);

// ---- the debugger (#786): its panels' reads and actions, an owner's ---------------------------

const carol: Principal = { user: "carol", level: "read" };

test("the debugger is an owner's: refused to a writer and a reader", async () => {
  const { call } = instance();
  for (const who of [bob, carol]) {
    await expect(call("debugRead", who, { process: "Steps" }, "toolbar")).rejects.toThrow(
      /run\.debug/,
    );
    await expect(
      call("debugAct", who, { process: "Steps" }, "toolbar", "start", { paused: true }),
    ).rejects.toThrow(/run\.debug/);
  }
});

test("a definition starts paused from the debugger; Run control steps, continues, and a breakpoint stops it", async () => {
  const { call } = instance();
  const definition = await call("debugRead", alice, { process: "Steps" }, "toolbar");
  expect(definition.context).toMatchObject({ mode: "definition", process: "Steps", live: false });
  const { started } = await call("debugAct", alice, { process: "Steps" }, "toolbar", "start", {
    paused: true,
  });
  expect(started).toMatch(/./);
  const target = { run: started as string };
  const read = (panel: Parameters<S["debugRead"]>[3]) => call("debugRead", alice, target, panel);
  type S = typeof server;
  // live, paused, its first proposal held
  const toolbar = await read("toolbar");
  expect(toolbar.context).toMatchObject({ mode: "live", live: true, process: "Steps" });
  expect(toolbar.models.toolbar?.control).toMatchObject({ status: "paused" });
  expect((await read("held")).models.held?.held.map((h) => h.event)).toEqual(["go"]);
  expect((await read("data")).models.data?.instance?.path).toEqual(["Steps", "Main", "Prep"]);
  // a step at the live edge commits the held proposal
  await call("debugAct", alice, target, "toolbar", "step", { kind: "into" });
  expect((await read("data")).models.data?.instance?.path).toEqual(["Steps", "Main", "Inner", "A"]);
  // a breakpoint on state B, then Continue: it stops there
  await call("debugAct", alice, target, "breakpoints", "set", {
    breakpoints: [{ kind: "state", state: "B" }],
  });
  expect((await read("breakpoints")).models.breakpoints?.breakpoints).toEqual([
    expect.objectContaining({ kind: "state", state: "B" }),
  ]);
  await call("debugAct", alice, target, "toolbar", "continue", {});
  const stopped = await read("toolbar");
  expect(stopped.models.toolbar?.control).toMatchObject({
    status: "paused",
    stopped: expect.objectContaining({}),
  });
  expect((await read("data")).models.data?.instance?.path).toEqual(["Steps", "Main", "Inner", "B"]);
  // Continue again: the run ends, read-only
  await call("debugAct", alice, target, "breakpoints", "set", { breakpoints: [] });
  await call("debugAct", alice, target, "toolbar", "continue", {});
  expect((await read("toolbar")).context).toMatchObject({ mode: "recorded", live: false });
  // the timeline and the run tree read
  expect((await read("timeline")).models.timeline?.timeline).toBeTruthy();
  expect((await read("tree")).models.tree?.tree).toMatchObject({ instance: "root" });
}, 30_000);

test("an upload is staged for the request of the instance it names, not another's of the same key", async () => {
  const { call } = instance();
  const run = await call("start", bob, "review", { title: "Q4" });
  const file = { name: "a.txt", type: "text/plain", data: btoa("a") };
  await expect(call("upload", bob, run.run, "approved", file, "root.9")).rejects.toThrow(
    /No request approved/,
  );
});

test("importing a registered run is an owner's: refused to a writer", async () => {
  const { call } = instance();
  const fixture = {
    run: "real",
    bundles: {},
    repository: "",
    index: "",
    owner: { kind: "person" as const, id: "user" },
    scenarios: [],
  };
  await expect(call("importRun", bob, fixture)).rejects.toThrow(/owner/);
});

test("an import is checked whole before anything is written: paths, hashes, ids, an existing run", async () => {
  const { call } = instance();
  const ok = {
    run: "imported",
    bundles: {},
    repository: btoa("x"),
    index: btoa("{}"),
    owner: { kind: "person" as const, id: "user" },
    scenarios: [],
  };
  const hash = "a".repeat(64);
  for (const [bad, why] of [
    [{ ...ok, bundles: { "../runs/r0001": { "x.json": btoa("{}") } } }, /hash/],
    [{ ...ok, bundles: { [hash]: { "../../runs/r0001/x": btoa("{}") } } }, /path/],
    [{ ...ok, bundles: { [hash]: { "process.json": btoa("{}") } } }, /bundle/],
    [{ ...ok, run: "../r1" }, /id/],
    [{ ...ok, scenarios: [{ id: "a/b", at: "x" }] }, /id/],
    [{ ...ok, repository: "not base64!" }, /base64/],
  ] as const)
    await expect(call("importRun", alice, bad as never)).rejects.toThrow(why);
  // an existing run is never written over
  const started = await call("start", alice, "review", { title: "Q4" });
  await expect(call("importRun", alice, { ...ok, run: started.run })).rejects.toThrow(/exists/);
  expect((await call("run", alice, started.run)).run.status).toBe("running");
}, 30_000);

test("a library set switches only while no run is live in the instance's engine", async () => {
  const { call } = instance();
  await call("start", alice, "review", { title: "Q4" });
  await expect(call("useLibrary", "examples")).rejects.toThrow(/live/);
  expect((await call("processes", alice)).map((p) => p.name)).toContain("review");
}, 30_000);
