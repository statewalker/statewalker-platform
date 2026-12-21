// The tally fragment's public contract (the assistant application, statewalker/statewalker-root#847),
// in the fragment declaration API (ADR fragment-declaration-api, statewalker/statewalker-root#1012):
// a count its server part keeps, reached through its adapter; its view shows it with +1 and
// Reset, and reloads on the typed change the server part announces.

import { adapterToken, changeToken, commandToken } from "@statewalker/core.kernel";
import { toStandardJsonSchema as json } from "@valibot/to-json-schema";
import * as v from "valibot";

export const ID = "org.statewalker.tally";

const None = json(v.strictObject({}));
const Count = json(
  v.object({ count: v.pipe(v.number(), v.integer(), v.minValue(0), v.description("The count")) }),
);

/** Adds one. */
export const Increment = commandToken(`${ID}/increment`, {
  title: "+1",
  input: None,
  output: Count,
});
/** Back to zero. */
export const ResetTally = commandToken(`${ID}/reset`, {
  title: "Reset Tally",
  input: None,
  output: Count,
});
/** The count. */
export const CountTally = commandToken(`${ID}/count`, {
  title: "Tally",
  access: "read",
  input: None,
  output: Count,
});
/** Opens the Tally view. */
export const ShowTally = commandToken(`${ID}/show`, {
  title: "Tally",
  access: "read",
  output: json(v.object({ surfaceId: v.pipe(v.string(), v.description("The view's surface")) })),
});

/** The count, as the commands and the view reach it: the only part of the runtime half that
 * knows the server part. It acts as its caller. */
export interface TallyApi {
  count(): Promise<number>;
  /** Adds `n`; the new count. */
  add(n: number): Promise<number>;
  /** Back to zero; 0. */
  reset(): Promise<number>;
}
export const Tally = adapterToken<TallyApi>(`${ID}/tally`);

/** The count changed. */
export const TallyChanged = changeToken<{ count: number }>(`${ID}/changed`);

export const TALLY_VIEW = "tally";
export const TALLY_TYPE = `${ID}/tally`;
