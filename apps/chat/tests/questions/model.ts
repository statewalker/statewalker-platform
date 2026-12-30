// A model's endpoint that notes what is asked of it: it hands each request on to `to`, an
// OpenAI-compatible endpoint, or says "OK" by itself, so that what a model would read is known without
// one.

import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { type Json, tokens } from "./set.ts";

export interface Noted {
  /** All that the model was given: the messages of its requests. */
  read: string;
  requests: number;
  /** Tokens given to the model, all its requests together. */
  tokens: number;
}

const textOf = (content: Json): string =>
  typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content.map((part) => part.text ?? "").join("\n")
      : "";

const SAID = {
  id: "said",
  created: 0,
  model: "none",
  choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "OK" } }],
  usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
};

const reach = (url: string, request: RequestInit) =>
  fetch(url, request).catch((e) => console.error(`${url}: ${e.cause ?? e}`));

export async function notingModel(to?: string, key = "") {
  let noted: Noted = { read: "", requests: 0, tokens: 0 };
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = Buffer.concat(chunks).toString();
    const asked = JSON.parse(body) as Json;
    noted.requests++;
    noted.tokens += tokens(JSON.stringify([asked.messages, asked.tools ?? []]));
    noted.read += asked.messages.map((m: Json) => textOf(m.content)).join("\n");
    if (!to) {
      if (!asked.stream) {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ ...SAID, object: "chat.completion" }));
        return;
      }
      const [{ message, ...choice }] = SAID.choices as Json;
      const chunk = { ...SAID, object: "chat.completion.chunk" };
      res.setHeader("content-type", "text/event-stream");
      res.end(
        `data: ${JSON.stringify({ ...chunk, choices: [{ ...choice, delta: message }] })}\n\ndata: [DONE]\n\n`,
      );
      return;
    }
    // a small model can say the same without end
    const most = Number(process.env.MAX_TOKENS);
    for (const key of ["max_tokens", "max_completion_tokens"])
      if (most && asked[key] > most) asked[key] = most;
    const answer = await reach(`${to.replace(/\/+$/, "")}${(req.url ?? "").replace(/^\/v1/, "")}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify(asked),
    });
    if (!answer) {
      res.writeHead(502).end();
      return;
    }
    res.writeHead(answer.status, {
      "content-type": answer.headers.get("content-type") ?? "application/json",
    });
    if (answer.body) for await (const c of answer.body) res.write(c);
    res.end();
  });
  // a small model on this machine takes minutes
  server.requestTimeout = 0;
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return {
    endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
    /** What was asked since the last time. */
    noted(): Noted {
      const last = noted;
      noted = { read: "", requests: 0, tokens: 0 };
      return last;
    },
    close: () => void server.close(),
  };
}
