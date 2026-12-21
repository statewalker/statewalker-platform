// The stand-in's script (model.ts) played by the scripted model (statewalker-ai's, an
// OpenAI-compatible endpoint), for the agent tests through system.agents itself
// (statewalker/statewalker-root#944). Each chat-completions request is read back as the step the
// fragment sent (system.agents renders a tool's result as the user's text, "Tool result: …"); the
// stand-in decides the answer, and the scripted model gives it: `CALL <tool> <args>` lines for tool
// calls, `SAY <text>` for text. The steps seen are kept, in order.

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { type ScriptedModel, scriptedModel } from "@statewalker/ai-environment/scripted-model";
import type { ModelStep } from "@statewalker/system.agents/api";
import { standInStep } from "./model.ts";

// biome-ignore lint/suspicious/noExplicitAny: a chat-completions body, as JSON
type Json = any;

const TOOL_RESULT = "Tool result: ";

const textOf = (content: unknown): string =>
  typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content.map((p: Json) => p?.text ?? "").join("")
      : "";

/** The step a chat-completions body carries, as the fragment sent it. */
export function stepOf(body: Json): ModelStep {
  const messages: ModelStep["messages"] = [];
  for (const m of body.messages ?? []) {
    const text = textOf(m.content);
    if (m.role === "system" || m.role === "developer") messages.push({ role: "system", text });
    else if (m.role === "assistant") messages.push({ role: "agent", text });
    else
      for (const part of text.split(/\n\n(?=Tool result: )/))
        messages.push(
          part.startsWith(TOOL_RESULT)
            ? { role: "tool", text: part.slice(TOOL_RESULT.length) }
            : { role: "user", text: part },
        );
  }
  const tools = (body.tools ?? []).map((t: Json) => ({
    name: t.function?.name,
    ...(t.function?.description ? { description: t.function.description } : {}),
    ...(t.function?.parameters ? { input: t.function.parameters } : {}),
  }));
  return { messages, tools };
}

/** Serves the stand-in on the scripted model; `base` is its endpoint (`…/v1`). */
export async function standInEndpoint(): Promise<{
  base: string;
  steps: ModelStep[];
  model: ScriptedModel;
  server: Server;
}> {
  const model = scriptedModel();
  const steps: ModelStep[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const headers = Object.entries(req.headers).flatMap(([k, v]) =>
      typeof v === "string" && k !== "content-length" ? [[k, v] as [string, string]] : [],
    );
    let body = chunks.length ? Buffer.concat(chunks).toString() : undefined;
    if (req.method === "POST" && req.url?.endsWith("/chat/completions") && body) {
      const json = JSON.parse(body);
      const step = stepOf(json);
      steps.push(step);
      const answer = standInStep(step);
      const command = answer.toolCalls?.length
        ? answer.toolCalls.map((c) => `CALL ${c.name} ${JSON.stringify(c.args ?? {})}`).join("\n")
        : `SAY ${answer.text ?? ""}`;
      body = JSON.stringify({ ...json, messages: [{ role: "user", content: command }] });
    }
    const answer = await model.fetch(
      new Request(`http://127.0.0.1${req.url}`, { method: req.method, headers, body }),
    );
    res.writeHead(answer.status, Object.fromEntries(answer.headers));
    res.end(Buffer.from(await answer.arrayBuffer()));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  return { base: `http://127.0.0.1:${port}/v1`, steps, model, server };
}
