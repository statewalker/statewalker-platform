// The tally fragment's public contract (the assistant application, statewalker/statewalker-root#847):
// a count its server half keeps; its view shows it with +1 and Reset.

import { commandToken } from "@statewalker/core.kernel";

export const ID = "org.statewalker.tally";

/** Adds one. */
export const Increment = commandToken<Record<string, never>, { count: number }>(`${ID}/increment`);
/** Back to zero. */
export const ResetTally = commandToken<Record<string, never>, { count: number }>(`${ID}/reset`);
/** The count. */
export const CountTally = commandToken<Record<string, never>, { count: number }>(`${ID}/count`, {
  access: "read",
});
/** Opens the Tally view. */
export const ShowTally = commandToken<Record<string, never>, { surfaceId: string }>(`${ID}/show`, {
  access: "read",
});

export const TALLY_VIEW = "tally";
export const TALLY_TYPE = `${ID}/tally`;
