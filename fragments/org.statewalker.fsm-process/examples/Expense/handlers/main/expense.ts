// The Expense process's handlers: each state opens its form and returns; nothing waits for a
// person. The triggers (triggers/) observe the answer, propose the event it decides and assign
// the variables it gives.
type Context = {
  variables: { expense?: { title?: string; amount?: number; approver?: string } };
  form(id: string, overrides?: { message?: string; to?: { kind: "person"; id: string } }): unknown;
};

export function Collect(ctx: Context) {
  ctx.form("details");
}

/** Asks whom the claim names, or the one who made it. */
export function Review(ctx: Context) {
  const { title, amount, approver } = ctx.variables.expense ?? {};
  ctx.form("ok", {
    ...(title ? { message: `Approve "${title}", ${amount}?` } : {}),
    ...(approver ? { to: { kind: "person", id: approver } } : {}),
  });
}
