// The Summarize process's handlers. Paste asks for the text; Review shows the agent's summary
// (the file it wrote) and asks for a decision. Draft has no handler: its prompt
// (prompts/Draft.md) makes it an agent state, which the engine runs through an agent adapter.
type Context = {
  variables: { title?: string };
  form(
    id: string,
    overrides?: { message?: string; display?: { kind: "file"; path: string; label?: string } },
  ): unknown;
};

export function Paste(ctx: Context) {
  ctx.form("source");
}

export function Review(ctx: Context) {
  ctx.form("ok", {
    message: `Publish "${ctx.variables.title}"?`,
    display: { kind: "file", path: "summary.md", label: "The summary" },
  });
}
