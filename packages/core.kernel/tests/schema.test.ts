// The kernel's schema API (research 08): its schemas are plain JSON Schema, Standard Schema and
// Standard JSON Schema at once, checked by the kernel's one validator.

import { expect, expectTypeOf, test } from "vitest";
import { type ArgsOf, commandToken, type ResultOf } from "../src/index.js";
import { declare, type Infer, s } from "../src/schema.js";

// the app runtime installs it; here the test does

const Name = s.string({ pattern: /\S/, maxLength: 3, description: "Who" });

test("a schema is plain JSON Schema: JSON.stringify gives it, keys in the options' order", () => {
  expect(JSON.stringify(Name)).toBe(
    '{"type":"string","pattern":"\\\\S","maxLength":3,"description":"Who"}',
  );
  const o = s.object({
    a: Name,
    b: s.optional(s.integer({ minimum: 0 })),
    c: s.nullable(s.boolean()),
  });
  expect(JSON.parse(JSON.stringify(o))).toEqual({
    type: "object",
    properties: {
      a: { type: "string", pattern: "\\S", maxLength: 3, description: "Who" },
      b: { type: "integer", minimum: 0 },
      c: { anyOf: [{ type: "boolean" }, { type: "null" }] },
    },
    required: ["a", "c"],
  });
  expect(Object.keys(o)).not.toContain("~standard");
});

test("Standard Schema: validate gives the value, or issues with paths", () => {
  const o = s.strict({ a: Name, list: s.array(s.enum(["x", "y"]), { maxItems: 2 }) });
  expect(o["~standard"].validate({ a: "ab", list: ["x"] })).toEqual({
    value: { a: "ab", list: ["x"] },
  });
  const bad = o["~standard"].validate({ a: "  ", list: ["z"], extra: 1 });
  expect("issues" in bad && bad.issues?.map((i) => i.path)).toEqual(
    expect.arrayContaining([["a"], ["list", 0], ["extra"]]),
  );
});

test("Standard JSON Schema: a command token takes it, and keeps plain JSON", () => {
  const t = commandToken("x.y/z", { title: "Z", input: s.strict({ a: Name }), output: Name });
  expect(JSON.parse(JSON.stringify(t))).toEqual(t);
  expect(t.input).toEqual({
    type: "object",
    properties: { a: { type: "string", pattern: "\\S", maxLength: 3, description: "Who" } },
    required: ["a"],
    additionalProperties: false,
  });
  expectTypeOf<ArgsOf<typeof t>>().toEqualTypeOf<{ a: string }>();
  expectTypeOf<ResultOf<typeof t>>().toEqualTypeOf<string>();
});

test("declare(ID).command: a record is a strict object; errors typed", () => {
  const { command } = declare("x.y");
  const t = command("z", {
    title: "Z",
    input: { a: Name, n: s.optional(s.number()) },
    output: s.object({ ok: s.literal(true) }),
    errors: { "not-found": s.object({ a: s.string() }, { description: 'No "{a}"' }) },
  });
  expect(t.input?.additionalProperties).toBe(false);
  expectTypeOf<ArgsOf<typeof t>>().toEqualTypeOf<{ a: string; n?: number | undefined }>();
  expectTypeOf<ResultOf<typeof t>>().toEqualTypeOf<{ ok: true }>();
});

test("the escape hatch: any JSON Schema, typed by its author, checked the same", () => {
  type Tree = { name: string; children?: Tree[] };
  const T = s.json<Tree>({
    $defs: {
      node: {
        type: "object",
        properties: {
          name: { type: "string" },
          children: { type: "array", items: { $ref: "#/$defs/node" } },
        },
        required: ["name"],
      },
    },
    $ref: "#/$defs/node",
  });
  expectTypeOf<Infer<typeof T>>().toEqualTypeOf<Tree>();
  expect(T["~standard"].validate({ name: "a", children: [{ name: "b" }] }).issues).toBeUndefined();
  expect(T["~standard"].validate({ name: "a", children: [{}] }).issues?.length).toBeGreaterThan(0);
});

test("formats and records are checked", () => {
  const D = s.record(s.string({ format: "date-time" }));
  expect(D["~standard"].validate({ a: "2026-12-21T10:00:00Z" }).issues).toBeUndefined();
  expect(D["~standard"].validate({ a: "yesterday" }).issues?.[0]?.path).toEqual(["a"]);
});

test("s.* checks with @cfworker/json-schema itself; stored state's checks import no checker", async () => {
  // Standard Schema is the validation API (statewalker/statewalker-root#1031): a kernel schema's
  // own validate calls the kernel's checker (json-check.ts), no schema library; state.ts and
  // standard.ts, which the host's cell opens, call each schema's validate and import no checker
  const { readFileSync } = await import("node:fs");
  const read = (file: string) => readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  expect(read("schema.ts")).toMatch(/^import \{ checkJson \} from "\.\/json-check\.js";$/m);
  expect(read("schema.ts")).not.toMatch(/from "(@cfworker[^"]*|valibot|zod)"/);
  for (const file of ["state.ts", "standard.ts"])
    expect(read(file), file).not.toMatch(
      /^import (?!type )[^;]*from "(\.\/json-check\.js|\.\/schema\.js|@cfworker[^"]*)"/m,
    );
});

test("s.describe keeps an optional property optional (merge gate, #529 H1)", () => {
  const shape = s.object({ a: s.describe(s.optional(s.string()), "x"), b: s.string() });
  expect((shape as unknown as { required?: string[] }).required).toEqual(["b"]);
  expect((shape as unknown as { properties: { a: object } }).properties.a).toEqual({
    type: "string",
    description: "x",
  });
});

test("s.string refuses a RegExp pattern with flags, which JSON Schema cannot carry (#529 H2)", () => {
  expect(() => s.string({ pattern: /^[a-z]+$/i })).toThrow(/flags/);
  expect((s.string({ pattern: /^[a-z]+$/ }) as unknown as { pattern: string }).pattern).toBe(
    "^[a-z]+$",
  );
});
