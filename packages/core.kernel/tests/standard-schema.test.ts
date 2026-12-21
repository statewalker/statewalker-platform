// Standard Schema is the validation API (ADR fragment-declaration-api, amendment of 2026-12-21;
// statewalker/statewalker-root#1031): every check is the schema's own `~standard.validate`. The
// kernel's `validate` asks the schema (plain JSON Schema as `s.json`), a command token keeps each
// schema's `~standard` beside its JSON, and stored state checks each `put` with its schema's own
// `validate`, refusing an async schema when the server part is defined and a `put` whose answer is
// a Promise. `s.*` is unchanged: its `validate` is @cfworker/json-schema's.

import { toStandardJsonSchema } from "@valibot/to-json-schema";
import * as v from "valibot";
import { describe, expect, expectTypeOf, test } from "vitest";
import * as z from "zod";
import {
  commandToken,
  defineServer,
  type JsonSchema,
  type Kv,
  openState,
  type StandardSchema,
  stateDeclarationOf,
  validate,
  validateAsync,
} from "../src/index.js";
import { declare, s } from "../src/schema.js";

function memoryKv(): Kv & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get: <T>(k: string) => (data.has(k) ? (JSON.parse(data.get(k) as string) as T) : undefined),
    put: (k, value) => void data.set(k, JSON.stringify(value)),
    delete: (k) => void data.delete(k),
    list: (prefix = "") =>
      [...data.keys()]
        .filter((k) => k.startsWith(prefix))
        .sort()
        .map((k) => [k, JSON.parse(data.get(k) as string)]),
  };
}

/** A Standard Schema of no library: accepts strings; `async` answers through a Promise. */
function standard(o: { async?: "always" | "after-probe" } = {}) {
  let calls = 0;
  const check = (value: unknown) =>
    typeof value === "string"
      ? { value }
      : { issues: [{ message: "Not a string", path: [{ key: "a/b" }, 0, "c~d"] }] };
  const schema: StandardSchema<string> & { calls: () => number } = {
    calls: () => calls,
    "~standard": {
      version: 1,
      vendor: "test",
      validate: (value: unknown) => {
        calls++;
        const answer = check(value);
        return o.async === "always" || (o.async === "after-probe" && calls > 1)
          ? Promise.resolve(answer)
          : answer;
      },
    },
  };
  return schema;
}

describe("validate: the schema's own ~standard.validate", () => {
  test("its issues become problems, each path a JSON Pointer (key segments too)", () => {
    const schema = standard();
    expect(validate(schema, "x")).toEqual([]);
    expect(validate(schema, 3)).toEqual([{ at: "/a~1b/0/c~0d", message: "Not a string" }]);
    expect(schema.calls()).toBe(2);
  });

  test("s.* is checked by its own validate, as before", () => {
    const Name = s.strict({ name: s.string({ maxLength: 3 }) });
    expect(validate(Name, { name: "Ada" })).toEqual([]);
    expect(validate(Name, { name: "Grace" })).toEqual([
      { at: "/name", message: expect.stringMatching(/long/) },
    ]);
    expect(Name["~standard"].validate({ name: "Grace" })).toEqual({
      issues: [{ message: expect.stringMatching(/long/), path: ["name"] }],
    });
  });

  test("plain JSON Schema with no ~standard is checked as s.json", () => {
    expect(validate({ type: "string" }, "x")).toEqual([]);
    expect(validate({ type: "string" }, 3)).toEqual([{ at: "/", message: expect.any(String) }]);
  });

  test("a Valibot schema is checked by Valibot, in its words", () => {
    const Name = v.object({ name: v.pipe(v.string(), v.maxLength(3, "Three at most")) });
    expect(validate(Name, { name: "Ada" })).toEqual([]);
    expect(validate(Name, { name: "Grace" })).toEqual([{ at: "/name", message: "Three at most" }]);
  });

  test("an async schema throws in validate; validateAsync awaits it", async () => {
    const schema = standard({ async: "always" });
    expect(() => validate(schema, "x")).toThrow(/async schema \(test\)/);
    expect(await validateAsync(schema, "x")).toEqual([]);
    expect(await validateAsync(schema, 1)).toEqual([
      { at: "/a~1b/0/c~0d", message: "Not a string" },
    ]);
  });
});

describe("command tokens keep each schema's own validate beside its JSON", () => {
  const ID = "org.example.std";
  const { command } = declare(ID, { toJsonSchema: toStandardJsonSchema });
  const Save = command("save", {
    title: "Save",
    input: v.strictObject({ name: v.pipe(v.string(), v.maxLength(3, "Three at most")) }),
    output: v.object({ saved: v.number() }),
    errors: { full: v.object({ max: v.number() }) },
  });
  // a record of schemas is the kernel's strict object, whatever library its members come from
  const Rename = command("rename", { title: "Rename", input: { name: v.string() } });

  test("its JSON is unchanged: the published contract", () => {
    expect(JSON.parse(JSON.stringify(Save))).toEqual({
      kind: "command",
      id: `${ID}/save`,
      title: "Save",
      input: {
        type: "object",
        properties: { name: { type: "string", maxLength: 3 } },
        required: ["name"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: { saved: { type: "number" } },
        required: ["saved"],
      },
      errors: {
        full: { type: "object", properties: { max: { type: "number" } }, required: ["max"] },
      },
    });
    expect(Object.keys(Save.input as object)).not.toContain("~standard");
  });

  test("its checks are Valibot's", () => {
    for (const schema of [Save.input, Save.output, Save.errors?.full])
      expect((schema as unknown as StandardSchema)["~standard"].vendor).toBe("valibot");
    expect(validate(Save.input as object, { name: "Grace" })).toEqual([
      { at: "/name", message: "Three at most" },
    ]);
    expect(validate(Save.errors?.full as object, { max: "3" })).toEqual([
      { at: "/max", message: expect.stringMatching(/number/i) },
    ]);
  });

  test("a record of schemas is a kernel schema, checked by s.*'s validate", () => {
    expect((Rename.input as unknown as StandardSchema)["~standard"].vendor).toBe("statewalker");
    expect(validate(Rename.input as object, { name: "x", other: 1 }).length).toBe(1);
  });

  test("commandToken keeps a library's validate (zod 4), and plain JSON as it is", () => {
    const Zod = commandToken(`${ID}/zod`, {
      title: "Zod",
      input: z.object({ n: z.number().max(3) }),
    });
    expect((Zod.input as unknown as StandardSchema)["~standard"].vendor).toBe("zod");
    expect(validate(Zod.input as object, { n: 4 })).toEqual([
      { at: "/n", message: expect.any(String) },
    ]);
    const plain: JsonSchema = { type: "object", properties: { n: { type: "number" } } };
    const Plain = commandToken(`${ID}/plain`, { title: "Plain", input: plain });
    expect(Plain.input).toBe(plain);
    expect(validate(Plain.input as object, { n: "x" })).toEqual([
      { at: "/n", message: expect.any(String) },
    ]);
  });

  test("an output side that says more than the input side is checked as its published JSON", () => {
    // zod's z.object is closed on output (merge gate, #555 H1)
    for (const output of [z.object({ a: z.string() }), s.from(z.object({ a: z.string() }))]) {
      const Out = commandToken(`${ID}/out`, { title: "Out", output });
      expect(Out.output?.additionalProperties).toBe(false);
      expect(validate(Out.output as object, { a: "x" })).toEqual([]);
      expect(validate(Out.output as object, { a: "x", b: 1 })).toEqual([
        { at: "/b", message: "Not expected." },
      ]);
      const Declared = declare(ID).command("out", { title: "Out", output });
      expect(validate(Declared.output as object, { a: "x", b: 1 }).length).toBe(1);
    }
  });

  test("a schema whose JSON can't be produced is still refused", () => {
    expect(() =>
      command("refined", {
        title: "Refined",
        input: v.pipe(
          v.object({ a: v.string() }),
          v.check(() => true),
        ),
      }),
    ).toThrow();
    expect(() => command("bare", { title: "Bare", input: v.object({}) })).not.toThrow();
    expect(() =>
      declare(ID).command("no-converter", { title: "No converter", input: v.object({}) }),
    ).toThrow(/without ~standard.jsonSchema/);
  });
});

describe("stored state: each put checked by its schema's own validate", () => {
  const declaration = {
    count: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0, "Not negative")), 0),
    name: v.nullable(v.string()),
    note: s.string({ default: "" }),
    // s.* is unchanged: a Valibot item in s.map is converted (s.from), checked as its JSON
    tags: s.map(s.from(v.array(v.string()), toStandardJsonSchema)),
  };

  test("a Valibot schema declares a key: its default, its check, its types", () => {
    const kv = memoryKv();
    const state = openState(kv, declaration);
    expect(state.get("count")).toBe(0);
    expect(state.get("name")).toBeUndefined();
    expectTypeOf(state.get("count")).toEqualTypeOf<number>();
    expectTypeOf(state.get("name")).toEqualTypeOf<string | null | undefined>();
    state.put("count", 2);
    state.put("name", "Ada");
    expect(state.get("count")).toBe(2);
    expect(() => state.put("count", -1)).toThrow('State "count": / Not negative');
    expect(() => state.put("count", 1.5)).toThrow(/State "count"/);
    expect(state.get("count")).toBe(2);
    state.map("tags").put("a", ["x"]);
    expect(() => state.map("tags").put("b", [1] as never)).toThrow(/State "tags\/b"/);
    expect([...kv.data.keys()]).toEqual(["count", "name", "tags/a"]);
  });

  test("a Valibot default given as a function is called", () => {
    const state = openState(memoryKv(), { list: v.optional(v.array(v.string()), () => ["a"]) });
    expect(state.get("list")).toEqual(["a"]);
  });

  test("an async state schema is refused when the server part is defined", () => {
    expect(() =>
      defineServer({}, { state: { a: v.objectAsync({ b: v.string() }) } as never }),
    ).toThrow(/State key "a": an async schema \(valibot\)/);
    expect(() => defineServer({}, { state: { a: standard({ async: "always" }) } })).toThrow(
      /State key "a": an async schema \(test\)/,
    );
    expect(() => defineServer({}, { state: { a: standard() } })).not.toThrow();
    // an s.* schema without a default, probed with undefined, which JSON Schema refuses by throwing
    expect(() =>
      defineServer({}, { state: { a: s.string(), b: s.map(s.string()) } }),
    ).not.toThrow();
  });

  test("a put whose validate answers a Promise throws at once and stores nothing", () => {
    const schema = standard({ async: "after-probe" });
    const server = defineServer({}, { state: { a: schema } });
    const kv = memoryKv();
    const state = openState(kv, stateDeclarationOf(server));
    expect(() => state.put("a", "x")).toThrow(/State "a": an async schema \(test\)/);
    expect(kv.data.size).toBe(0);
  });
});
