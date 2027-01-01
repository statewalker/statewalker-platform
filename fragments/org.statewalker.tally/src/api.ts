// The tally fragment's public contract (the assistant application, statewalker/statewalker-root#847),
// in the fragment declaration API (ADR fragment-declaration-api, statewalker/statewalker-root#1012):
// a count its server part keeps, reached through its adapter; its view shows it with +1 and
// Reset, and reloads on the typed change the server part announces. Every key is built by
// `declare(ID)` from the id written once; its schemas are core.sdk's builders.

import { declare, type Infer, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.tally";
const { command, adapter, change, viewObject } = declare(ID);

const CountSchema = s.object({ count: s.integer({ minimum: 0, description: "The count" }) });

/** The count. */
export type TallyCount = Infer<typeof CountSchema>;

/** Adds one. */
export const Increment = command("increment", {
  title: "+1",
  input: {},
  output: CountSchema,
});
/** Back to zero. */
export const ResetTally = command("reset", {
  title: "Reset Tally",
  input: {},
  output: CountSchema,
});
/** The count. */
export const CountTally = command("count", {
  title: "Tally",
  access: "read",
  input: {},
  output: CountSchema,
});
/** Opens the Tally view. */
export const ShowTally = command("show", {
  title: "Tally",
  tags: ["notes"],
  access: "read",
  output: s.object({ surfaceId: s.string({ description: "The view's surface" }) }),
});

/** The count, as the commands and the view reach it: the only part of the runtime half that
 * knows the server part. It acts as its caller. The server part's methods are checked against it
 * (`ServerOf<TallyApi>`, src/server.ts). */
export interface TallyApi {
  count(): Promise<number>;
  /** Adds `n`; the new count. */
  add(n: number): Promise<number>;
  /** Back to zero; 0. */
  reset(): Promise<number>;
}
export const Tally = adapter<TallyApi>("tally");

/** The count changed. */
export const TallyChanged = change<TallyCount>("changed");

/** The Tally view's object (one per runtime) and its type. */
export const TallyView = viewObject("tally");
export const TALLY_VIEW = TallyView.id;
export const TALLY_TYPE = TallyView.type;
