import type { StateContext } from "@statewalker/fsm.process";

// The Expense process's handlers open its forms; nothing waits for a person. Its triggers observe
// the answers.

export function Describe(ctx: StateContext) {
  ctx.form("details");
}

export function Attach(ctx: StateContext) {
  ctx.form("receipt");
}

export async function Approve(ctx: StateContext) {
  const { title, amount } = (ctx.variables.expense ?? {}) as { title?: string; amount?: number };
  await ctx.files.write(
    "summary.md",
    `# ${title}\n\nAmount: **${amount}** ${ctx.variables.currency ?? ""}\n`,
  );
  ctx.show("summary", { kind: "file", path: "summary.md", label: "Summary" });
  const { approver } = ctx.variables as { approver?: string };
  ctx.form("ok", approver ? { to: { kind: "person", id: approver } } : undefined);
}
