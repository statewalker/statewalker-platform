// hello's contract written in Valibot through the kernel's `./schema` entry (research 10): raw
// Valibot schemas, the converter given once to `declare`. Valibot is this module's dependency
// only: a build that evaluates it (S4) leaves plain JSON behind.
import { toStandardJsonSchema } from "@valibot/to-json-schema";
import * as v from "valibot";
import { declare, type Infer, s } from "../../../src/schema.js";

export const ID = "org.statewalker.hello";
const { command } = declare(ID, { toJsonSchema: toStandardJsonSchema });

const Name = v.pipe(v.string(), v.regex(/\S/), v.maxLength(100), v.description("Who to greet"));
const Count = v.pipe(v.number(), v.integer(), v.minValue(0));
const Greeting = v.object({ message: v.string(), count: Count });
// an exported type through `s.from`: the kernel's `Schema<…>`, no Valibot type in api.d.ts
const GreetingsSchema = s.from(
  v.object({ count: Count, last: v.nullable(v.string()) }),
  toStandardJsonSchema,
);
const Status = v.object({
  status: v.string(),
  output: v.optional(Greeting),
  error: v.optional(v.unknown()),
});
export type Greetings = Infer<typeof GreetingsSchema>;

export const Greet = command("greet", {
  title: "Greet",
  expose: ["agent", "mcp"],
  input: { name: Name },
  output: Greeting,
});
export const CountGreetings = command("greetings", {
  title: "Greetings",
  access: "read",
  input: {},
  output: GreetingsSchema,
});
export const GreetLater = command("greet-later", {
  title: "Greet later",
  input: { name: Name, seconds: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(3600)) },
  output: v.object({ job: v.pipe(v.string(), v.description("The job's id")) }),
});
export const GreetingJob = command("greeting-job", {
  title: "Greeting job",
  access: "read",
  input: { job: v.string() },
  output: Status,
  errors: {
    "not-found": v.pipe(v.object({ job: v.string() }), v.description('No greeting job "{job}"')),
  },
});
