// research 08: the kernel's JSON-native schema API and the same API on Valibot give the same JSON
// Schema for hello's contracts and the shapes fragments use, and the same verdicts.

import { expect, test } from "vitest";
import { validate } from "../src/index.js";
import { installValidator, s } from "../src/schema.js";
import { check, jsonOf, sv } from "./schema-valibot-impl.js";

installValidator(validate);

// biome-ignore lint/suspicious/noExplicitAny: both implementations
const cases = (b: any) => {
  const Name = b.string({ pattern: /\S/, maxLength: 100, description: "Who to greet" });
  const Count = b.integer({ minimum: 0 });
  const Greeting = b.object({ message: b.string(), count: Count });
  return {
    Name,
    greetInput: b.strict({ name: Name }),
    greetings: b.object({ count: Count, last: b.nullable(b.string()) }),
    status: b.object({
      status: b.string(),
      output: b.optional(Greeting),
      error: b.optional(b.unknown()),
    }),
    seconds: b.integer({ minimum: 1, maximum: 3600, description: "How long" }),
    notFound: b.object({ job: b.string() }, { description: 'No greeting job "{job}"' }),
    files: b.strict({ uri: b.string(), encoding: b.optional(b.enum(["text", "base64"])) }),
    list: b.array(b.string({ description: "A path" })),
    union: b.union([b.literal("a"), b.number()]),
    record: b.record(b.boolean()),
  };
};

test("the same JSON Schema, key for key", () => {
  const ours = cases(s);
  const theirs = cases(sv);
  for (const [name, x] of Object.entries(ours))
    expect(JSON.stringify(x), name).toBe(
      JSON.stringify(jsonOf(theirs[name as keyof typeof theirs])),
    );
});

test("the same verdicts", () => {
  const ours = cases(s);
  const theirs = cases(sv);
  const values = [
    { name: "a" },
    { name: " " },
    { name: "a", x: 1 },
    {},
    "x",
    3,
    { uri: "u", encoding: "hex" },
    { a: true },
  ];
  for (const [name, x] of Object.entries(ours))
    for (const value of values)
      expect(
        !validate(JSON.parse(JSON.stringify(x)), value).length,
        `${name} ${JSON.stringify(value)}`,
      ).toBe(check(theirs[name as keyof typeof theirs], value));
});
