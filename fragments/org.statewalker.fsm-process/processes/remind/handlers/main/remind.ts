import type { StateContext } from "@statewalker/fsm.process";

export function Approve(ctx: StateContext) {
  ctx.form("approved");
}
