// The Expense process's handlers: each state opens its form and returns; nothing waits for a
// person. The triggers (triggers/) observe the answer, propose the event it decides and assign
// the variables it gives.
type Context = { form(id: string): unknown };

export function Collect(ctx: Context) {
  ctx.form("details");
}

export function Review(ctx: Context) {
  ctx.form("ok");
}
