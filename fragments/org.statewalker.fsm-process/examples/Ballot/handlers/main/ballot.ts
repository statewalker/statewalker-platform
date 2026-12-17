// The Ballot process's handler: asks the voter, naming them and the question.
type Context = {
  variables: { voter?: string; question?: string };
  form(id: string, overrides?: { message?: string }): unknown;
};

export function Cast(ctx: Context) {
  ctx.form("ballot", { message: `${ctx.variables.voter}: ${ctx.variables.question}` });
}
