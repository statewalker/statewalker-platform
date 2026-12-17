import type { StateContext } from "@statewalker/fsm.process";

/** How many items a batch spawns. */
const ITEMS = 120;

export function Spread(ctx: StateContext) {
  for (let i = 0; i < ITEMS; i++) ctx.spawn(`item${i}`, { process: "Item" });
}
