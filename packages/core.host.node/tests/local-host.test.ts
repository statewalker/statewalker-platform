// The cells in one process with a catalog of one fragment: sign-in, a runtime created and run
// through the edge, its state kept across `sleep()`, and the Node files backend registered (no other).

import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import {
  type Application,
  adapter,
  adapterToken,
  command,
  commandToken,
  defineFragment,
  defineServer,
  newCatalog,
  type Remote,
  type ServerContext,
} from "@statewalker/core.sdk";
import { filesBackends } from "@statewalker/core.sdk/files";
import { s } from "@statewalker/core.sdk/schema";
import { expect, test, vi } from "vitest";
import "../src/backends.js";
import { localHost } from "../src/index.js";

const Echo = commandToken("org.example.echo/echo", {
  title: "Echo",
  input: s.json<{ text: string }>({ type: "object" }),
  output: s.json<string>({}),
});
const echo = defineFragment({
  id: "org.example.echo",
  contributes: [command(Echo, async (_scope, { text }) => `echo: ${text}`)],
});
const app: Application = { id: "org.example.app.echo", version: "1.0.0", fragments: [echo.id] };
const catalog = newCatalog([app], [echo]);

test("a runtime is created and runs a command through the edge; sleep keeps its state", async () => {
  const h = localHost(catalog);
  const alice = await h.login("alice");
  await h.api("runtime", "alice/echo", "create", {
    id: "alice/echo",
    owner: "alice",
    application: app.id,
  });
  const run = async () => {
    const res = await h.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${alice}` },
        body: JSON.stringify({ name: "alice/echo", args: [Echo.id, { text: "hi" }] }),
      }),
    );
    return { status: res.status, body: (await res.json()) as { value?: unknown } };
  };
  expect(await run()).toEqual({ status: 200, body: { value: "echo: hi" } });
  h.sleep();
  expect(await run()).toEqual({ status: 200, body: { value: "echo: hi" } });
});

test("./backends registers the node backend; the host registers no fragment's backend (no s3)", () => {
  // ADR minimal-core (statewalker-root#836): S3 is system.s3's, enabled by an application's entries.
  expect(filesBackends()).toContain("node");
  expect(filesBackends()).not.toContain("s3");
});

// A fragment instance's alarm (statewalker/statewalker-root#785): its server half sets it through
// `ctx.alarm`; when it comes, the host wakes the instance (evicted or not) and calls its server
// method `alarm`.
const Wake = commandToken("org.example.sleeper/wake-at", {
  title: "Wake at",
  input: s.json<{ at: number }>({ type: "object" }),
  output: s.json<null>({}),
});
const Woken = commandToken("org.example.sleeper/woken", {
  title: "Woken",
  input: s.json<Record<string, never>>({ type: "object" }),
  output: s.json<number>({}),
});
const sleeperState = { woken: s.integer({ default: 0 }) };
type SleeperCtx = ServerContext<typeof sleeperState>;
const sleeperServer = defineServer(
  {
    wakeAt: (ctx: SleeperCtx, at: number) => {
      ctx.alarm.set(at);
      return null;
    },
    woken: ({ state }: SleeperCtx) => state.get("woken"),
    alarm: ({ state }: SleeperCtx) => state.put("woken", state.get("woken") + 1),
  },
  { state: sleeperState },
);
type SleeperApi = Remote<typeof sleeperServer>;
const Sleeper = adapterToken<SleeperApi>("org.example.sleeper/server");
const sleeper = defineFragment({
  id: "org.example.sleeper",
  server: sleeperServer,
  contributes: [
    adapter<SleeperApi, typeof sleeperServer>(Sleeper, (f) => f.server),
    command(Wake, async (ctx, { at }) => ctx.get(Sleeper).wakeAt(at)),
    command(Woken, async (ctx) => ctx.get(Sleeper).woken()),
  ],
});
const sleeperApp: Application = {
  id: "org.example.app.sleeper",
  version: "1.0.0",
  fragments: [sleeper.id],
};

test("a fragment instance's alarm wakes it after an eviction and calls its server's alarm", async () => {
  const h = localHost(newCatalog([sleeperApp], [sleeper]));
  const RT = "alice/sleeper";
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: sleeperApp.id });
  const run = (command: { id: string }, args: object = {}) =>
    h.api("runtime", RT, "run", command.id, args);
  const at = Date.now() + 60_000;
  await run(Wake, { at });
  expect(h.alarms()).toEqual({ [`fragment:${RT}/${sleeper.id}`]: at });
  h.sleep();
  await h.runAlarms(at - 1);
  expect(await run(Woken)).toBe(0);
  h.sleep();
  await h.runAlarms(at);
  expect(h.alarms()).toEqual({});
  expect(await run(Woken)).toBe(1);
});

test("a fragment instance's alarm fires by itself when it comes, as a Durable Object's does", async () => {
  const h = localHost(newCatalog([sleeperApp], [sleeper]));
  const RT = "alice/sleeper";
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: sleeperApp.id });
  const run = (command: { id: string }, args: object = {}) =>
    h.api("runtime", RT, "run", command.id, args);
  await run(Wake, { at: Date.now() + 50 });
  h.sleep();
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(h.alarms()).toEqual({});
  expect(await run(Woken)).toBe(1);
});

// The host on CellB in process (statewalker/statewalker-root#878): every object's storage, its alarm
// included, is kept in a data directory, so a host started again over it fires an alarm set
// before the restart, as a Durable Object's alarm survives a restart of workerd.
test("an alarm set before a host restart fires after it", async () => {
  const data = mkdtempSync(`${tmpdir()}/local-host-`);
  const catalog = newCatalog([sleeperApp], [sleeper]);
  const RT = "alice/sleeper";
  const first = localHost(catalog, { data });
  await first.api("runtime", RT, "create", { id: RT, owner: "alice", application: sleeperApp.id });
  const at = Date.now() + 300;
  await first.api("runtime", RT, "run", Wake.id, { at });
  await first.close();
  const again = localHost(catalog, { data });
  try {
    expect(again.alarms()).toEqual({ [`fragment:${RT}/${sleeper.id}`]: at });
    await new Promise((resolve) => setTimeout(resolve, at - Date.now() + 500));
    expect(again.alarms()).toEqual({});
    expect(await again.api("runtime", RT, "run", Woken.id, {})).toBe(1);
  } finally {
    await again.close();
  }
  // it waits for a real alarm: a machine that pauses for some seconds is no failure
}, 30_000);

// CellB up to 0.30 kept its data in celld's format, which a later one still reads, and keeps. The
// objects' ids differ by format: opened in the other one, every object would start empty.
test("a data directory in celld's format is found again, and a new one is in workerd's", async () => {
  const catalog = newCatalog([sleeperApp], [sleeper]);
  const RT = "alice/sleeper";
  const old = mkdtempSync(`${tmpdir()}/local-host-`);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const kept = async (data: string) => {
    const at = Date.now() + 3_600_000;
    const first = localHost(catalog, { data });
    await first.api("runtime", RT, "create", {
      id: RT,
      owner: "alice",
      application: sleeperApp.id,
    });
    await first.api("runtime", RT, "run", Wake.id, { at });
    await first.runAlarms(at);
    await first.close();
    vi.unstubAllEnvs();
    for (let i = 0; i < 2; i++) {
      const again = localHost(catalog, { data });
      expect(await again.api("runtime", RT, "run", Woken.id, {})).toBe(1);
      await again.close();
    }
    // the objects' databases: flat files in celld's format, in a directory each class in workerd's
    return readdirSync(data).filter((f) => /_[0-9a-f]{64}\.sqlite$/.test(f)).length;
  };
  try {
    vi.stubEnv("CELLB_STORAGE_FORMAT", "celld");
    expect(await kept(old)).toBeGreaterThan(0);
    expect(warn.mock.calls.flat().join()).toContain("celld's storage format");
    warn.mockClear();
    expect(await kept(mkdtempSync(`${tmpdir()}/local-host-`))).toBe(0);
    expect(warn).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllEnvs();
    warn.mockRestore();
  }
});

// A fragment instance's SQL storage (statewalker/statewalker-root#862): its server half reaches
// the Durable Object's SQLite (`ctx.storage`, the storage its kv lives in) for tables of its own,
// such as a search index; they survive an eviction and the instance's purge drops them.
const Count = commandToken("org.example.counter/count", {
  title: "Count",
  input: s.json<Record<string, never>>({ type: "object" }),
  output: s.json<number>({}),
});
const counterServer = defineServer({
  count: ({ storage }) => {
    storage.sql.exec("CREATE TABLE IF NOT EXISTS hits (n INTEGER)");
    storage.sql.exec("INSERT INTO hits (n) VALUES (1)");
    return Number(storage.sql.exec("SELECT COUNT(*) AS n FROM hits").toArray()[0]?.n);
  },
  inTransaction: ({ storage }) => storage.transaction(async () => "done"),
});
type CounterApi = Remote<typeof counterServer>;
const Counter = adapterToken<CounterApi>("org.example.counter/server");
const counter = defineFragment({
  id: "org.example.counter",
  server: counterServer,
  contributes: [
    adapter<CounterApi, typeof counterServer>(Counter, (f) => f.server),
    command(Count, async (ctx) => {
      expect(await ctx.get(Counter).inTransaction()).toBe("done");
      return ctx.get(Counter).count();
    }),
  ],
});
// a second fragment with a table of the same name: each instance has its own storage
const Other = commandToken("org.example.other/count", {
  title: "Count",
  input: s.json<Record<string, never>>({ type: "object" }),
  output: s.json<number>({}),
});
const OtherCounter = adapterToken<CounterApi>("org.example.other/server");
const other = defineFragment({
  id: "org.example.other",
  server: counterServer,
  contributes: [
    adapter<CounterApi, typeof counterServer>(OtherCounter, (f) => f.server),
    command(Other, async (ctx) => ctx.get(OtherCounter).count()),
  ],
});
const counterApp: Application = {
  id: "org.example.app.counter",
  version: "1.0.0",
  fragments: [counter.id, other.id],
};

test("a fragment instance's server half keeps tables of its own in its own SQL storage", async () => {
  const h = localHost(newCatalog([counterApp], [counter, other]));
  const RT = "alice/counter";
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: counterApp.id });
  const run = () => h.api("runtime", RT, "run", Count.id, {});
  expect(await run()).toBe(1);
  h.sleep();
  expect(await run()).toBe(2);
  // the other fragment's `hits` is its own instance's: it never sees the counter's rows
  expect(await h.api("runtime", RT, "run", Other.id, {})).toBe(1);
  expect(await run()).toBe(3);
  // and its tables sit beside the instance's kv, which they leave as it was
  const dump = (await h.api("fragment", `${RT}/${counter.id}`, "dump")) as Record<string, unknown>;
  expect(Object.keys(dump).sort()).toEqual(["hits", "kv"]);
});

// A turn's writes are committed after it. A host that closes between the two drops them, and the
// commit left over must not throw: nothing could catch it, and the process would end with it. The
// call that wrote fails, though: it must not say that its writes are saved.
// CellB before 0.31.1 let it throw.
const Busy = commandToken("org.example.busy/work", {
  title: "Work",
  input: s.json<Record<string, never>>({ type: "object" }),
  output: s.json<null>({}),
});
const busyServer = defineServer({
  work: async ({ storage }) => {
    storage.sql.exec("CREATE TABLE IF NOT EXISTS hits (n INTEGER)");
    try {
      for (;;) {
        storage.sql.exec("INSERT INTO hits (n) VALUES (1)"); // throws once the host is closed
        await new Promise((resolve) => setImmediate(resolve)); // so a commit always waits
      }
    } catch {
      return null; // as if all were saved: the call must fail all the same
    }
  },
});
type BusyApi = Remote<typeof busyServer>;
const BusyServer = adapterToken<BusyApi>("org.example.busy/server");
const busy = defineFragment({
  id: "org.example.busy",
  server: busyServer,
  contributes: [
    adapter<BusyApi, typeof busyServer>(BusyServer, (f) => f.server),
    command(Busy, async (ctx) => ctx.get(BusyServer).work()),
  ],
});
const busyApp: Application = { id: "org.example.app.busy", version: "1.0.0", fragments: [busy.id] };

test("a host closes while its objects still write: their calls fail, and nothing else throws", async () => {
  const failed: unknown[] = [];
  const seen = (e: unknown) => void failed.push(e);
  const others = process.listeners("uncaughtException");
  process.removeAllListeners("uncaughtException");
  process.on("uncaughtException", seen);
  try {
    const h = localHost(newCatalog([busyApp], [busy]));
    const work = Array.from({ length: 3 }, async (_, i) => {
      const id = `alice/busy${i}`;
      await h.api("runtime", id, "create", { id, owner: "alice", application: busyApp.id });
      return h.api("runtime", id, "run", Busy.id, {});
    });
    const ended = Promise.allSettled(work);
    await new Promise((resolve) => setTimeout(resolve, 200));
    await h.close();
    expect((await ended).map((r) => r.status)).toEqual(Array(3).fill("rejected"));
    await new Promise((resolve) => setTimeout(resolve, 20));
  } finally {
    process.off("uncaughtException", seen);
    for (const l of others) process.on("uncaughtException", l);
  }
  expect(failed).toEqual([]);
}, 20_000);
