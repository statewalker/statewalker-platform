import type { StateContext } from "@statewalker/fsm.process";

export async function Draft(ctx: StateContext) {
  await ctx.files.write("notes.md", "# Notes\n\ndraft\n");
}

export async function Final(ctx: StateContext) {
  await ctx.files.write("notes.md", "# Notes\n\nfinal\n");
}
