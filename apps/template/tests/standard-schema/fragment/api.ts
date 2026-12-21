// The contract of the Standard Schema test fragment (statewalker/statewalker-root#1031): a
// command written in Valibot (its input, output and declared error, checked by Valibot), one in
// the kernel's `s.*` (checked by @cfworker/json-schema), and the gateway to its server part, whose
// stored state mixes both.

import type { Failed } from "@statewalker/core.kernel";
import { declare, s } from "@statewalker/core.kernel/schema";
import { toStandardJsonSchema } from "@valibot/to-json-schema";
import * as v from "valibot";

export const ID = "org.example.standard-schema";
const { command, adapter } = declare(ID, { toJsonSchema: toStandardJsonSchema });

/** The most a count may be. */
export const MAX = 100;

/** Saves a name and a count: Valibot checks both, and the count's ceiling is a declared error. */
export const Save = command("save", {
  title: "Save",
  input: v.strictObject({
    name: v.pipe(v.string(), v.maxLength(10, "Ten characters at most")),
    count: v.pipe(v.number(), v.integer()),
  }),
  output: v.object({ saved: v.number() }),
  errors: { full: v.pipe(v.object({ max: v.number() }), v.description("At most {max}")) },
});

/** What is stored. */
export const Load = command("load", {
  title: "Load",
  access: "read",
  input: {},
  output: v.object({ name: v.nullable(v.string()), count: v.number(), note: v.string() }),
});

/** Keeps a note: the kernel's `s.*`, as before. */
export const Note = command("note", {
  title: "Note",
  input: { text: s.string({ maxLength: 5, description: "The note (5 characters at most)" }) },
  output: s.string(),
});

/** Stores a count unchecked by the command, so the server part's state check is what refuses
 * it: "refused" when it did, and nothing stored. */
export const Force = command("force", {
  title: "Force",
  input: { count: s.number() },
  output: s.enum(["stored", "refused"]),
});

export interface StoreApi {
  save(name: string, count: number): Promise<{ saved: number } | Failed<"full", { max: number }>>;
  load(): Promise<{ name: string | null; count: number; note: string }>;
  note(text: string): Promise<string>;
  force(count: number): Promise<"stored" | "refused">;
}
export const Store = adapter<StoreApi>("store");
