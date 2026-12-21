// Standard Schema is the validation API in the runtime (ADR fragment-declaration-api, amendment of
// 2026-12-21; statewalker/statewalker-root#1031): a command's input, output and declared errors'
// data are checked by the schema object its token declares, `~standard.validate`, not only by its
// JSON. A Valibot contract is checked by Valibot (its own messages), an async schema is awaited,
// and the JSON agents read is unchanged. Stored state declared in Valibot is checked by Valibot in
// the host's fragment instance.

import {
  type Application,
  adapter,
  command,
  defineFragment,
  defineServer,
  fail,
  forward,
  newCatalog,
  type ServerContext,
  type StandardSchema,
  via,
  withServer,
} from "@statewalker/core.kernel";
import { declare, s } from "@statewalker/core.kernel/schema";
import { toStandardJsonSchema } from "@valibot/to-json-schema";
import * as v from "valibot";
import { afterEach, expect, test, vi } from "vitest";
import { localHost } from "../src/index.js";

const ID = "org.example.standard";
const { command: token, adapter: adapterToken } = declare(ID, {
  toJsonSchema: toStandardJsonSchema,
});

const Save = token("save", {
  title: "Save",
  input: v.strictObject({
    name: v.pipe(v.string(), v.maxLength(5, "Five characters at most")),
    count: v.pipe(v.number(), v.integer(), v.minValue(0)),
  }),
  output: v.object({ saved: v.number() }),
  errors: {
    full: v.pipe(v.object({ max: v.number() }), v.description("At most {max}")),
  },
});

/** Answers whatever it is asked to, to check the result against `output`. */
const Echo = token("echo", {
  title: "Echo",
  input: { value: s.unknown() },
  output: v.object({ ok: v.boolean() }),
});

/** An input schema whose `validate` answers a Promise: awaited. */
const asyncInput: StandardSchema & { type: "object" } = {
  type: "object",
  "~standard": {
    version: 1,
    vendor: "test",
    validate: async (value) =>
      (value as { code?: unknown })?.code === "ok"
        ? { value }
        : { issues: [{ message: "Not the code", path: ["code"] }] },
  },
};
const Unlock = token("unlock", {
  title: "Unlock",
  input: asyncInput as never,
  output: s.boolean(),
});

const state = {
  count: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0, "Not negative")), 0),
};
type Ctx = ServerContext<typeof state>;
const server = defineServer(
  {
    count: ({ state }: Ctx) => state.get("count"),
    set: ({ state }: Ctx, n: number) => {
      state.put("count", n);
      return n;
    },
  },
  { state },
);

interface StoreApi {
  count(): Promise<number>;
  set(n: number): Promise<number>;
}
const Store = adapterToken<StoreApi>("store");
const Count = token("count", { title: "Count", input: {}, output: s.number() });
const SetCount = token("set", { title: "Set", input: { n: s.number() }, output: s.number() });

const fragment = withServer(
  defineFragment({
    id: ID,
    contributes: [
      adapter(Store, forward("count", "set")),
      command(Save, async (_ctx, { count }) => {
        if (count > 100) fail(Save, "full", { max: 100 });
        if (count === 99) fail(Save, "full", { max: "lots" } as never);
        return { saved: count };
      }),
      command(Echo, async (_ctx, { value }) => value as never),
      command(Unlock, async () => true),
      command(Count, via(Store, "count")),
      command(SetCount, via(Store, "set"), { args: ({ n }) => [n] }),
    ],
  }),
  server,
);

async function setUp() {
  const app: Application = { id: "org.example.app.standard", version: "1.0.0", fragments: [ID] };
  const h = localHost(newCatalog([app], [fragment]));
  const RT = "alice/standard";
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: app.id });
  const token_ = await h.login("alice");
  const entry = (method: string, ...args: unknown[]) =>
    h.api("runtime", RT, "entry", token_, RT, method, args) as Promise<{
      value?: unknown;
      failure?: { code: string; message: string; data?: unknown };
    }>;
  const run = (id: string, args: object) => entry("run", id, args);
  return { h, run };
}

let logged: ReturnType<typeof vi.spyOn>;
afterEach(() => logged?.mockRestore());

test("a Valibot input is checked by Valibot, in its words, its JSON unchanged", async () => {
  const { run } = await setUp();
  expect(await run(Save.id, { name: "Ada", count: 2 })).toEqual({ value: { saved: 2 } });
  expect((await run(Save.id, { name: "Grace!", count: 2 })).failure).toEqual({
    code: "invalid-input",
    message: "Invalid arguments: name: Five characters at most",
    data: { problems: [{ at: "/name", message: "Five characters at most" }] },
  });
  expect((await run(Save.id, { name: "Ada", count: 1, x: 1 })).failure?.code).toBe("invalid-input");
  expect(JSON.parse(JSON.stringify(Save.input))).toEqual({
    type: "object",
    properties: {
      name: { type: "string", maxLength: 5 },
      count: { type: "integer", minimum: 0 },
    },
    required: ["name", "count"],
    additionalProperties: false,
  });
});

test("a declared error's data and a result are checked by Valibot", async () => {
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const { run } = await setUp();
  expect((await run(Save.id, { name: "Ada", count: 101 })).failure).toEqual({
    code: "full",
    message: "At most 100",
    data: { max: 100 },
  });
  // data that does not fit the error's schema, a result that does not fit `output`: internal
  expect((await run(Save.id, { name: "Ada", count: 99 })).failure?.code).toBe("internal");
  expect(await run(Echo.id, { value: { ok: true } })).toEqual({ value: { ok: true } });
  expect((await run(Echo.id, { value: { ok: "yes" } })).failure?.code).toBe("internal");
});

test("an async input schema is awaited", async () => {
  const { run } = await setUp();
  expect(await run(Unlock.id, { code: "ok" })).toEqual({ value: true });
  expect((await run(Unlock.id, { code: "no" })).failure).toMatchObject({
    code: "invalid-input",
    data: { problems: [{ at: "/code", message: "Not the code" }] },
  });
});

test("stored state declared in Valibot: each put checked by Valibot in the instance", async () => {
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const { h, run } = await setUp();
  expect(await run(Count.id, {})).toEqual({ value: 0 });
  expect(await run(SetCount.id, { n: 3 })).toEqual({ value: 3 });
  expect((await run(SetCount.id, { n: -1 })).failure?.code).toBe("internal");
  expect(String(logged.mock.calls.flat().join(" "))).toMatch(/State "count": \/ Not negative/);
  await h.sleep();
  expect(await run(Count.id, {})).toEqual({ value: 3 });
});
