// What leaks a library into api.d.ts (research 10, P2's finding): a type written over a library
// schema's own type. The tokens themselves stay clean.
import { toStandardJsonSchema } from "@valibot/to-json-schema";
import * as v from "valibot";
import { declare, type Infer } from "../../../src/schema.js";

export const ID = "org.example.leak";
const { command } = declare(ID, { toJsonSchema: toStandardJsonSchema });
const Greeting = v.object({ message: v.string() });
/** Leaks: `Infer<typeof Greeting>` names `v.ObjectSchema<…>` in api.d.ts. */
export type Greeting = Infer<typeof Greeting>;
export const Greet = command("greet", {
  title: "Greet",
  input: { name: v.string() },
  output: Greeting,
});
