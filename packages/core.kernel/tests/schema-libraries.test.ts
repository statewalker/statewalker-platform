// Library schemas through the kernel's `./schema` entry (research 10): hello's contract written
// with the builders, with Valibot and with zod 4 gives the same plain JSON tokens (zod's dialect
// aside, listed) and the same handler types.
import { toStandardJsonSchema } from "@valibot/to-json-schema";
import * as v from "valibot";
import { expect, expectTypeOf, test } from "vitest";
import * as z from "zod";
import { type ArgsOf, type ErrorsOf, type ResultOf, validate } from "../src/index.js";
import { declare, type Infer, type InferInput, installValidator, s } from "../src/schema.js";
import * as S from "./fixtures/libraries/api-s.js";
import * as V from "./fixtures/libraries/api-valibot.js";
import * as Z from "./fixtures/libraries/api-zod.js";

installValidator(validate);

const tokens = (m: Record<string, unknown>) =>
  JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(m).filter(([k]) => k !== "ID"))));

/** Where two JSON values differ: `<path> <a> <b>`. */
function diff(a: unknown, b: unknown, at = ""): string[] {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  if (a && b && typeof a === "object" && typeof b === "object")
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) =>
      diff((a as never)[k], (b as never)[k], `${at}/${k}`),
    );
  return [`${at} ${JSON.stringify(a)} ${JSON.stringify(b)}`];
}

test("Valibot through declare(ID, { toJsonSchema }): the same JSON as s.*, byte for byte", () => {
  expect(JSON.stringify(tokens(V))).toBe(JSON.stringify(tokens(S)));
});

test("zod 4: the same JSON as s.*, but for zod's own dialect", () => {
  const MAX = Number.MAX_SAFE_INTEGER;
  // key order differs (zod writes `description` where `.describe` stands); the values:
  expect(diff(tokens(S), tokens(Z)).sort()).toEqual(
    [
      // `z.int()` bounds every integer to the safe range
      `/CountGreetings/output/properties/count/maximum undefined ${MAX}`,
      `/Greet/output/properties/count/maximum undefined ${MAX}`,
      `/GreetingJob/output/properties/output/properties/count/maximum undefined ${MAX}`,
      // `z.object` is closed on its output side: a result with more fields is refused
      "/CountGreetings/output/additionalProperties undefined false",
      // a nullable string is a type list, not anyOf (here inside a whole zod object)
      '/CountGreetings/output/properties/last/anyOf [{"type":"string"},{"type":"null"}] undefined',
      '/CountGreetings/output/properties/last/type undefined ["string","null"]',
      "/Greet/output/additionalProperties undefined false",
      "/GreetLater/output/additionalProperties undefined false",
      "/GreetingJob/output/additionalProperties undefined false",
      "/GreetingJob/output/properties/output/additionalProperties undefined false",
      "/GreetingJob/errors/not-found/additionalProperties undefined false",
    ].sort(),
  );
});

test("the handlers' types are the library's, the same in the three forms", () => {
  type Args = { name: string };
  type Greeting = { message: string; count: number };
  expectTypeOf<ArgsOf<typeof V.Greet>>().toEqualTypeOf<Args>();
  expectTypeOf<ArgsOf<typeof Z.Greet>>().toEqualTypeOf<Args>();
  expectTypeOf<ArgsOf<typeof S.Greet>>().toEqualTypeOf<Args>();
  expectTypeOf<ResultOf<typeof V.Greet>>().toEqualTypeOf<Greeting>();
  expectTypeOf<ResultOf<typeof Z.Greet>>().toEqualTypeOf<Greeting>();
  expectTypeOf<ArgsOf<typeof V.GreetLater>>().toEqualTypeOf<{ name: string; seconds: number }>();
  expectTypeOf<ArgsOf<typeof Z.GreetLater>>().toEqualTypeOf<{ name: string; seconds: number }>();
  type Status = {
    status: string;
    output?: Greeting | undefined;
    error?: unknown;
  };
  expectTypeOf<ResultOf<typeof V.GreetingJob>>().toEqualTypeOf<Status>();
  expectTypeOf<ResultOf<typeof Z.GreetingJob>>().toEqualTypeOf<Status>();
  expectTypeOf<ErrorsOf<typeof V.GreetingJob>>().toEqualTypeOf<{ "not-found": { job: string } }>();
  expectTypeOf<ErrorsOf<typeof Z.GreetingJob>>().toEqualTypeOf<{ "not-found": { job: string } }>();
  expectTypeOf<V.Greetings>().toEqualTypeOf<S.Greetings>();
  expectTypeOf<Z.Greetings>().toEqualTypeOf<S.Greetings>();
});

test("s.from: a library schema as a kernel schema, checked by the kernel's validator", () => {
  const Lib = z.object({ name: z.string().max(3) });
  const K = s.from(Lib);
  expect(JSON.parse(JSON.stringify(K))).toEqual({
    type: "object",
    properties: { name: { type: "string", maxLength: 3 } },
    required: ["name"],
  });
  // the output side is kept for results
  expect(K["~standard"].jsonSchema.output({ target: "draft-2020-12" }).additionalProperties).toBe(
    false,
  );
  expect(K["~standard"].vendor).toBe("statewalker");
  expect(K["~standard"].validate({ name: "abcd" }).issues?.[0]?.path).toEqual(["name"]);
  expectTypeOf<Infer<typeof K>>().toEqualTypeOf<{ name: string }>();
  // Valibot needs its converter
  expect(() => s.from(v.string())).toThrow(/toJsonSchema/);
  expect(s.from(v.string(), toStandardJsonSchema)).toEqual({ type: "string" });
});

test("library schemas mix with the builders; optional when the library accepts undefined", () => {
  const O = s.strict({
    a: z.string().max(2),
    b: z.number().optional(),
    c: s.optional(s.boolean()),
    d: s.from(v.optional(v.string()), toStandardJsonSchema),
    list: s.array(z.enum(["x", "y"])),
  });
  expect(JSON.parse(JSON.stringify(O))).toEqual({
    type: "object",
    properties: {
      a: { type: "string", maxLength: 2 },
      b: { type: "number" },
      c: { type: "boolean" },
      d: { type: "string" },
      list: { type: "array", items: { type: "string", enum: ["x", "y"] } },
    },
    required: ["a", "list"],
    additionalProperties: false,
  });
  expectTypeOf<Infer<typeof O>>().toEqualTypeOf<{
    a: string;
    list: ("x" | "y")[];
    b?: number | undefined;
    c?: boolean | undefined;
    d?: string | undefined;
  }>();
});

test("a default is input-optional: the handler gets what was sent, nothing is filled in", () => {
  const { command } = declare("x.y");
  const t = command("z", { title: "Z", input: { n: z.number().default(1) }, output: z.number() });
  expect(t.input?.required).toEqual([]);
  expectTypeOf<ArgsOf<typeof t>>().toEqualTypeOf<{ n?: number | undefined }>();
  // the library's two sides, as the kernel reads them
  expectTypeOf<InferInput<z.ZodDefault<z.ZodNumber>>>().toEqualTypeOf<number | undefined>();
  expectTypeOf<Infer<z.ZodDefault<z.ZodNumber>>>().toEqualTypeOf<number>();
});

test("a transform JSON Schema can't say is refused when the token is made", () => {
  const { command } = declare("x.y");
  expect(() =>
    command("z", { title: "Z", input: { n: z.string().transform((x) => x.length) } }),
  ).toThrow();
  expect(() =>
    declare("x.y", { toJsonSchema: toStandardJsonSchema }).command("z", {
      title: "Z",
      input: {
        n: v.pipe(
          v.string(),
          v.transform((x) => x.length),
        ),
      },
    }),
  ).toThrow();
});
