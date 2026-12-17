// The TeamPoll process's handlers. Ask opens its form; Poll starts one Ballot child per voter,
// each under a fixed key, so running Poll again (after a reload) starts no second ballot.
type Context = {
  variables: { poll?: { question: string; voters: string } };
  form(id: string): unknown;
  spawn(key: string, request: { process: string; parameters?: Record<string, unknown> }): unknown;
};

export function Ask(ctx: Context) {
  ctx.form("setup");
}

export function Poll(ctx: Context) {
  const poll = ctx.variables.poll;
  if (!poll) return;
  const voters = poll.voters
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
  voters.forEach((voter, i) => {
    ctx.spawn(`ballot-${i + 1}`, {
      process: "Ballot",
      parameters: { voter, question: poll.question },
    });
  });
}
