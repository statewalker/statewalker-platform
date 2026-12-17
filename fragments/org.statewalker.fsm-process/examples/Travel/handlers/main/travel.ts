// The Travel process's handler: asks, naming the destination.
type Context = {
  variables: { destination?: string };
  form(id: string, overrides?: { message?: string }): unknown;
};

export function Choose(ctx: Context) {
  ctx.form("travel", { message: `How to get there ({ctx.variables.destination})?` });
}
