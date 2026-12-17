// The Trip process's handlers. Plan starts its two children at once, each under a fixed key;
// Confirm asks, naming what the children chose.
type Context = {
  variables: { destination?: string; booking?: { travel: string; stay: string } };
  form(id: string, overrides?: { message?: string }): unknown;
  spawn(key: string, request: { process: string; parameters?: Record<string, unknown> }): unknown;
};

export function Plan(ctx: Context) {
  const parameters = { destination: ctx.variables.destination };
  ctx.spawn("travel", { process: "Travel", parameters });
  ctx.spawn("stay", { process: "Stay", parameters });
}

export function Confirm(ctx: Context) {
  const { destination, booking } = ctx.variables;
  if (!booking) return;
  ctx.form("ok", {
    message: `Book ${booking.travel} travel and a ${booking.stay} in ${destination}?`,
  });
}
