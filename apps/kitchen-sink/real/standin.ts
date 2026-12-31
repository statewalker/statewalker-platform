// A stand-in for the model, to try the trial itself: what it calls and says is written beside each
// question, whatever it is asked.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

type Json = any;
export interface Part { calls?: [string, object][]; say?: string }

export async function standIn(parts: Record<string, Part[]>) {
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    if (!req.url?.endsWith("/chat/completions")) {
      res.setHeader("content-type", "application/json");
      return void res.end(JSON.stringify({ object: "list", data: [{ id: "sonnet", object: "model" }] }));
    }
    const body: Json = JSON.parse(Buffer.concat(chunks).toString());
    const text = (m: Json) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? ""));
    const asked = body.messages.findLastIndex((m: Json) => m.role === "user" && Object.keys(parts).some((q) => text(m).includes(q)));
    const mine = parts[Object.keys(parts).find((q) => asked >= 0 && text(body.messages[asked]).includes(q)) ?? ""] ?? [{ say: "?" }];
    const step = body.messages.slice(asked + 1).filter((m: Json) => m.role === "assistant").length;
    const part = mine[Math.min(step, mine.length - 1)] as Part;
    if (process.env.SEEN) console.log(step, body.tools?.map((t: Json) => t.function.name).join(), text(body.messages.at(-1)).slice(0, 700));
    const calls = part.calls?.map(([name, args], index) => ({ index, id: `c${step}-${index}-${Date.now()}`, type: "function", function: { name, arguments: JSON.stringify(args) } }));
    const delta = { role: "assistant", content: part.say ?? null, ...(calls ? { tool_calls: calls } : {}) };
    const base = { id: "x", created: 1, model: body.model };
    const usage = { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 };
    const finish = calls ? "tool_calls" : "stop";
    if (!body.stream) {
      res.setHeader("content-type", "application/json");
      return void res.end(JSON.stringify({ ...base, object: "chat.completion", usage, choices: [{ index: 0, message: delta, finish_reason: finish }] }));
    }
    res.setHeader("content-type", "text/event-stream");
    const send = (x: Json) => res.write(`data: ${JSON.stringify({ ...base, object: "chat.completion.chunk", ...x })}\n\n`);
    send({ choices: [{ index: 0, delta, finish_reason: null }] });
    send({ choices: [{ index: 0, delta: {}, finish_reason: finish }], usage });
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
}
