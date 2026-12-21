// Typed stored state in a host's fragment instance (statewalker/statewalker-root#1027): the server
// part declares its state (`defineServer(methods, { state })`), its methods reach it as
// `ctx.state`, which the host opens over the instance's storage: a key never written reads its
// default, a value survives the instance's sleep, a bad `put` throws to the caller and stores
// nothing, a family (`s.map`) is stored as `<name>/<sub>`, and keyed instances have the same
// declaration with values of their own.

import {
  type Application,
  defineFragment,
  defineServer,
  newCatalog,
  type ServerContext,
  withServer,
} from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";
import { expect, test } from "vitest";
import { localHost } from "../src/index.js";

const state = {
  count: s.integer({ default: 0 }),
  tags: s.map(s.array(s.string())),
};
type Ctx = ServerContext<typeof state>;

const server = defineServer(
  {
    count: ({ state }: Ctx) => state.get("count"),
    add: ({ state }: Ctx, n: number) => {
      state.put("count", state.get("count") + n);
      return state.get("count");
    },
    tag: ({ state }: Ctx, sub: string, tags: string[]) => state.map("tags").put(sub, tags),
    tags: ({ state }: Ctx, prefix?: string) => state.map("tags").list(prefix),
  },
  { state },
);
const fragment = withServer(defineFragment({ id: "org.example.stored", contributes: [] }), server);
const app: Application = {
  id: "org.example.app.stored",
  version: "1.0.0",
  fragments: [fragment.id],
};
const RT = "alice/stored";

async function host() {
  const h = localHost(newCatalog([app], [fragment]));
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: app.id });
  const call = (method: string, args: unknown[] = [], key?: string) =>
    h.api(
      "fragment",
      `${RT}/${fragment.id}${key ? `:${key}` : ""}`,
      "invoke",
      RT,
      fragment.id,
      method,
      args,
      { appRuntime: RT },
      ...(key ? [key] : []),
    );
  return { h, call };
}

test("a key never written reads its default; a value survives the instance's sleep", async () => {
  const { h, call } = await host();
  expect(await call("count")).toBe(0);
  expect(await call("add", [2])).toBe(2);
  h.sleep();
  expect(await call("add", [3])).toBe(5);
});

test("a bad put throws to the caller and stores nothing", async () => {
  const { call } = await host();
  await call("add", [1]);
  await expect(call("add", [0.5])).rejects.toThrow(/State "count"/);
  expect(await call("count")).toBe(1);
  await expect(call("tag", ["a", [1]])).rejects.toThrow(/State "tags\/a"/);
  expect(await call("tags")).toEqual([]);
});

test("a family is stored as <name>/<sub>, beside the plain keys", async () => {
  const { h, call } = await host();
  await call("tag", ["a/1", ["x"]]);
  await call("tag", ["b", ["y"]]);
  expect(await call("tags", ["a/"])).toEqual([["a/1", ["x"]]]);
  const dump = (await h.api("fragment", `${RT}/${fragment.id}`, "dump")) as {
    kv: [string, string][];
  };
  const stored = Object.fromEntries(dump.kv.map(([k, v]) => [k, JSON.parse(v)]));
  expect(stored).toMatchObject({ "tags/a/1": ["x"], "tags/b": ["y"] });
});

test("keyed instances share the declaration, each with values of its own", async () => {
  const { call } = await host();
  expect(await call("add", [4], "k1")).toBe(4);
  expect(await call("add", [1], "k2")).toBe(1);
  expect(await call("count")).toBe(0);
  expect(await call("count", [], "k1")).toBe(4);
});
