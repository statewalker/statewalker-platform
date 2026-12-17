import type { StateContext } from "@statewalker/fsm.process";

export function Greet(ctx: StateContext) {
  ctx.form("ack");
}
