// The Triage process's handler: Report asks for the issue. Classify has no handler: its prompt
// (prompts/Classify.md) makes it an agent state; the agent may ask the reporter through the
// engine's `ask` tool, which opens a request on Classify (`agent-ask-1`).
type Context = { form(id: string): unknown };

export function Report(ctx: Context) {
  ctx.form("issue");
}
