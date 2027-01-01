// The Ballot process's handler: asks the voter, by name, the question.
type Context = {
  variables: { voter?: string; question?: string };
  form(id: string, overrides?: { message?: string; to?: { kind: "person"; id: string } }): unknown;
};

export function Cast(ctx: Context) {
  const { voter, question } = ctx.variables;
  ctx.form("ballot", {
    ...(question ? { message: question } : {}),
    ...(voter ? { to: { kind: "person", id: voter } } : {}),
  });
}
