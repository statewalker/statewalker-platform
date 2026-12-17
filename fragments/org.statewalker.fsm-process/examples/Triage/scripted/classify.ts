// The scripted stand-in of Classify, for runtimes where no agent CLI runs (the browser, the
// explorer) and for offline runs. Like the agent, it asks the reporter which component is
// affected, through the engine's `ask` tool, and classifies with the answer.
type Tool = {
  name: string;
  run(input: Record<string, unknown>, o: { signal: AbortSignal }): Promise<unknown>;
};
type Call = { tools: Tool[] };

const COMPONENT = {
  type: "object",
  properties: { component: { type: "string", enum: ["billing", "search", "login"] } },
  required: ["component"],
};

export async function Classify(call: Call, { signal }: { signal: AbortSignal }) {
  const ask = call.tools.find((t) => t.name === "ask");
  if (!ask) throw new Error("Classify needs the ask tool");
  const result = (await ask.run(
    { message: "Which component is affected?", schema: COMPONENT },
    { signal },
  )) as { action: string; value?: { component?: string } };
  const component = result.value?.component ?? "search";
  return {
    outputs: { severity: component === "search" ? "low" : "high", component },
    summary: `Classified as ${component}.`,
  };
}
