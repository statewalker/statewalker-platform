// A fragment whose schemas are all Valibot (statewalker/statewalker-root#1031): its tokens come
// from the kernel's `declare` (no `./schema`), so neither its Worker nor the host's cell around it
// carries @cfworker/json-schema; Valibot checks its command and its stored state.

import { declare } from "@statewalker/core.kernel";
import { toStandardJsonSchema } from "@valibot/to-json-schema";
import * as v from "valibot";

export const ID = "org.example.valibot-only";
const { command, adapter } = declare(ID);

/** Counts up by `by` (1 to 10): Valibot checks it, and the total kept by the server part. */
export const Add = command("add", {
  title: "Add",
  input: toStandardJsonSchema(
    v.strictObject({
      by: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(10, "Ten at most")),
    }),
  ),
  output: toStandardJsonSchema(v.object({ total: v.number() })),
});

export interface TotalApi {
  add(by: number): Promise<{ total: number }>;
}
export const Total = adapter<TotalApi>("total");
