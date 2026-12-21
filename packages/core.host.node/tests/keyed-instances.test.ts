// Keyed fragment instances (statewalker/statewalker-root#954; core.kernel instances.ts): a fragment
// reaches further instances of itself, `<app runtime>/<fragment id>:<key>`, from its runtime half
// (`f.instance(key)`) and from its own instances (`ctx.instances`). Each keeps its own storage and
// alarm; the main instance registers every key, and its purge, the runtime's removal and its
// export and import walk them.

import {
  type Application,
  adapter,
  adapterToken,
  type Ctx as CallCtx,
  command,
  commandToken,
  defineFragment,
  defineServer,
  instanceName,
  instanceOf,
  newCatalog,
  type Remote,
  type ServerContext,
  type ServerInstances,
} from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";
import { afterEach, expect, test, vi } from "vitest";
import { localHost } from "../src/index.js";

const ID = "org.example.keyed";
const RT = "alice/keyed";

/** What each instance stores: values by name (`v/<name>`). */
const state = { v: s.map(s.unknown()) };
type Ctx = ServerContext<typeof state>;

type Put = (ctx: Ctx, name: string, value: unknown) => string | null;

const server = defineServer(
  {
    put: (ctx: Ctx, name: string, value: unknown) => {
      ctx.state.map("v").put(name, value);
      return ctx.key ?? null;
    },
    get: (ctx: Ctx, name: string) => ctx.state.map("v").get(name) ?? null,
    /** From this instance to another: keyed `target`, or the main one without. */
    relay: (ctx: Ctx, target: string | null, name: string, value: unknown) => {
      const instances = ctx.instances as ServerInstances<{ put: Put }>;
      return target === null
        ? instances.main.put(name, value)
        : instances.get(target).put(name, value);
    },
    keys: (ctx: Ctx) => ctx.instances.keys(),
    drop: (ctx: Ctx, key: string) => ctx.instances.delete(key),
    arm: (ctx: Ctx, at: number) => ctx.alarm.set(at),
    alarm: (ctx: Ctx) => {
      ctx.state.map("v").put("fired", ctx.key ?? "main");
    },
    workflows: (ctx: Ctx) => ctx.workflows !== undefined,
    export: (ctx: Ctx) => ({ key: ctx.key ?? null, items: ctx.state.map("v").get("item") ?? null }),
    import: (ctx: Ctx, data: { items: unknown }) => {
      ctx.state.map("v").put("item", data.items);
    },
  },
  { state },
);

type Args = { key?: string };
const Put = commandToken(`${ID}/put`, {
  title: "Put",
  input: s.json<Args & { name: string; value: unknown }>({ type: "object" }),
  output: s.json<string | null>({}),
});
const Get = commandToken(`${ID}/get`, {
  title: "Get",
  input: s.json<Args & { name: string }>({ type: "object" }),
});
const Relay = commandToken(`${ID}/relay`, {
  title: "Relay",
  input: s.json<Args & { target: string | null; name: string; value: unknown }>({ type: "object" }),
  output: s.json<null>({}),
});
const Keys = commandToken(`${ID}/keys`, {
  title: "Keys",
  input: s.json<Args>({ type: "object" }),
  output: s.json<string[]>({}),
});
const Drop = commandToken(`${ID}/drop`, {
  title: "Drop",
  input: s.json<Args & { target: string }>({ type: "object" }),
  output: s.json<null>({}),
});
const Arm = commandToken(`${ID}/arm`, {
  title: "Arm",
  input: s.json<Args & { at: number }>({ type: "object" }),
  output: s.json<null>({}),
});

/** A fragment's gateway: its main instance, or the one keyed `key`. */
interface KeyedApi {
  on(key?: string): Remote<typeof server>;
}
const Keyed = (id: string) => adapterToken<KeyedApi>(`${id}/instances`);
const on = (ctx: CallCtx, key?: string) => ctx.get(Keyed(ID)).on(key);

const keyed = defineFragment({
  id: ID,
  server,
  contributes: [
    adapter<KeyedApi, typeof server>(Keyed(ID), (f) => ({
      on: (key) => (key === undefined ? f.server : f.instance(key).server),
    })),
    command(Put, async (ctx, { key, name, value }) => on(ctx, key).put(name, value)),
    command(Get, async (ctx, { key, name }) => on(ctx, key).get(name)),
    command(Relay, async (ctx, { key, target, name, value }) => {
      await on(ctx, key).relay(target, name, value);
      return null;
    }),
    command(Keys, async (ctx, { key }) => on(ctx, key).keys()),
    command(Drop, async (ctx, { key, target }) => {
      await on(ctx, key).drop(target);
      return null;
    }),
    command(Arm, async (ctx, { key, at }) => {
      await on(ctx, key).arm(at);
      return null;
    }),
  ],
});
// another fragment with the same server methods and keys: it reaches only its own instances
const OTHER = "org.example.other";
const OtherPut = commandToken(`${OTHER}/put`, {
  title: "Put",
  input: s.json<{ key: string; name: string; value: unknown }>({ type: "object" }),
  output: s.json<string | null>({}),
});
const OtherRelay = commandToken(`${OTHER}/relay`, {
  title: "Relay",
  input: s.json<{ target: string; name: string; value: unknown }>({ type: "object" }),
  output: s.json<null>({}),
});
const other = defineFragment({
  id: OTHER,
  server,
  contributes: [
    adapter<KeyedApi, typeof server>(Keyed(OTHER), (f) => ({
      on: (key) => (key === undefined ? f.server : f.instance(key).server),
    })),
    command(OtherPut, async (ctx, { key, name, value }) =>
      ctx.get(Keyed(OTHER)).on(key).put(name, value),
    ),
    command(OtherRelay, async (ctx, { target, name, value }) => {
      await ctx.get(Keyed(OTHER)).on().relay(target, name, value);
      return null;
    }),
  ],
});
const app: Application = {
  id: "org.example.app.keyed",
  version: "1.0.0",
  fragments: [ID, OTHER],
};
const catalog = newCatalog([app], [keyed, other]);

async function runtime(env: Record<string, string> = {}) {
  const h = localHost(catalog, { env });
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: app.id });
  const run = (token: { id: string }, args: object): Promise<unknown> =>
    h.api("runtime", RT, "run", token.id, args);
  return { h, run };
}

afterEach(() => void vi.useRealTimers());

test("an instance name says its runtime, fragment and key", () => {
  expect(instanceName(RT, ID)).toBe(`${RT}/${ID}`);
  expect(instanceName(RT, ID, "run:1")).toBe(`${RT}/${ID}:run:1`);
  expect(instanceOf(`${RT}/${ID}`)).toEqual({ appRuntime: RT, fragmentId: ID });
  expect(instanceOf(`${RT}/${ID}:run:1`)).toEqual({ appRuntime: RT, fragmentId: ID, key: "run:1" });
  expect(() => instanceName(RT, ID, "a/b")).toThrow("not an instance key");
  expect(() => instanceName(RT, ID, "")).toThrow("not an instance key");
  expect(() => instanceName(RT, ID, "x".repeat(129))).toThrow("not an instance key");
  expect(instanceOf("nothing")).toBeUndefined();
});

test("each keyed instance keeps its own storage and knows its key", async () => {
  const { run } = await runtime();
  expect(await run(Put, { name: "item", value: "main" })).toBeNull();
  expect(await run(Put, { key: "a", name: "item", value: "A" })).toBe("a");
  expect(await run(Put, { key: "b", name: "item", value: "B" })).toBe("b");
  expect(await run(Get, { name: "item" })).toBe("main");
  expect(await run(Get, { key: "a", name: "item" })).toBe("A");
  expect(await run(Get, { key: "b", name: "item" })).toBe("B");
  expect(await run(Get, { key: "c", name: "item" })).toBeNull();
  // a malformed key is refused before any instance is reached (`instanceName` above says why)
  await expect(run(Put, { key: "a/b", name: "item", value: 1 })).rejects.toThrow(
    "Something went wrong",
  );
});

test("instances reach each other and the main one registers every key", async () => {
  const { run } = await runtime();
  await run(Relay, { key: "a", target: "b", name: "from-a", value: 1 });
  await run(Relay, { key: "b", target: null, name: "from-b", value: 2 });
  await run(Relay, { target: "c", name: "from-main", value: 3 });
  expect(await run(Get, { key: "b", name: "from-a" })).toBe(1);
  expect(await run(Get, { name: "from-b" })).toBe(2);
  expect(await run(Get, { key: "c", name: "from-main" })).toBe(3);
  expect(await run(Keys, {})).toEqual(["a", "b", "c"]);
  expect(await run(Keys, { key: "a" })).toEqual(["a", "b", "c"]);
});

test("deleting a keyed instance purges it and drops its key", async () => {
  const { h, run } = await runtime();
  await run(Put, { key: "a", name: "item", value: "A" });
  await run(Put, { key: "b", name: "item", value: "B" });
  await run(Drop, { key: "b", target: "a" });
  expect(await run(Keys, {})).toEqual(["b"]);
  expect(await h.api("fragment", `${RT}/${ID}:a`, "stats")).toMatchObject({ keys: [] });
  // called again, it starts empty and registers again
  expect(await run(Get, { key: "a", name: "item" })).toBeNull();
  expect(await run(Keys, {})).toEqual(["a", "b"]);
});

test("a keyed instance's alarm runs `alarm` with its key, after an eviction", async () => {
  const { h, run } = await runtime();
  const at = Date.now() + 60_000;
  await run(Arm, { key: "a", at });
  expect(h.alarms()).toEqual({ [`fragment:${RT}/${ID}:a`]: at });
  h.sleep();
  await h.runAlarms(at);
  expect(await run(Get, { key: "a", name: "fired" })).toBe("a");
  expect(await run(Get, { name: "fired" })).toBeNull();
});

test("removing the runtime purges every keyed instance with the main one", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T00:00:00Z"));
  const { h, run } = await runtime({ RUNTIME_REMOVAL_DAYS: "1" });
  await run(Put, { name: "item", value: "main" });
  await run(Put, { key: "a", name: "item", value: "A" });
  await run(Put, { key: "b", name: "item", value: "B" });
  await h.api("runtime", RT, "removeRuntime");
  vi.setSystemTime(new Date("2026-12-02T00:00:01Z"));
  await h.runAlarms();
  for (const name of [`${RT}/${ID}`, `${RT}/${ID}:a`, `${RT}/${ID}:b`])
    expect(await h.api("fragment", name, "stats")).toMatchObject({ keys: [] });
});

test("uninstalling the fragment with its data purges its keyed instances", async () => {
  const { h, run } = await runtime();
  await run(Put, { key: "a", name: "item", value: "A" });
  await h.api("runtime", RT, "remove", ID, { deleteData: true });
  expect(await h.api("fragment", `${RT}/${ID}:a`, "stats")).toMatchObject({ keys: [] });
});

test("an export carries each keyed instance's data, and an import restores it", async () => {
  const { h, run } = await runtime();
  await run(Put, { name: "item", value: "main" });
  await run(Put, { key: "a", name: "item", value: "A" });
  const bundle = (await h.api("runtime", RT, "exportRuntime", { data: true })) as {
    data: Record<string, unknown>;
  };
  expect(bundle.data).toEqual({
    [ID]: { key: null, items: "main" },
    [`${ID}:a`]: { key: "a", items: "A" },
    [OTHER]: { key: null, items: null },
  });
  await h.api("runtime", "bob/copy", "importRuntime", { id: "bob/copy", owner: "bob", bundle });
  expect(await h.api("fragment", `bob/copy/${ID}`, "instanceKeys")).toEqual(["a"]);
  const read = (key?: string) =>
    h.api(
      "fragment",
      instanceName("bob/copy", ID, key),
      "invoke",
      "bob/copy",
      ID,
      "get",
      ["item"],
      undefined,
      key,
    );
  expect(await read()).toBe("main");
  expect(await read("a")).toBe("A");
});

test("another fragment, under the same key, reaches only its own instances", async () => {
  const { h, run } = await runtime();
  await run(Put, { key: "a", name: "item", value: "mine" });
  expect(await run(OtherPut, { key: "a", name: "item", value: "theirs" })).toBe("a");
  await run(OtherRelay, { target: "a", name: "item", value: "relayed" });
  expect(await run(Get, { key: "a", name: "item" })).toBe("mine");
  expect(await h.api("fragment", `${RT}/${OTHER}`, "instanceKeys")).toEqual(["a"]);
  expect(await run(Keys, {})).toEqual(["a"]);
});

test("the edge reaches no keyed instance: a fragment route names a fragment, never a key", async () => {
  const { h, run } = await runtime();
  await run(Put, { key: "a", name: "item", value: "A" });
  const token = await h.login("alice");
  for (const path of [`fragments/${ID}:a/x`, `fragments/${ID}%3Aa/x`]) {
    const res = await h.fetch(
      new Request(`http://local/runtimes/${RT}/${path}`, {
        headers: { authorization: `Bearer ${token}` },
      }),
    );
    expect(res.status, path).toBe(404);
  }
  await expect(h.fetch(new Request("http://local/api/fragment/invoke"))).resolves.toHaveProperty(
    "status",
    404,
  );
});
