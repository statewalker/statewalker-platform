// The Stay process's handler: asks, naming the destination.
type Context = {
  variables: { destination?: string };
  form(id: string, overrides?: { message?: string }): unknown;
};

export function Choose(ctx: Context) {
  ctx.form("stay", { message: `Where to stay ({ctx.variables.destination})?` });
}
