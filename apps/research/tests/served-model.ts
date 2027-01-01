// statewalker-ai's scripted model as an OpenAI-compatible endpoint, on a port of this machine: a
// model the tests hold in their hands.

import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { type ScriptedModel, scriptedModel } from "@statewalker/ai-environment/scripted-model";

export interface ServedModel {
  model: ScriptedModel;
  /** Its address, without the "/v1". */
  base: string;
  close(): void;
}

type Asked = { stream?: boolean; messages: { role: string; content: unknown }[] };

/** `text` as an OpenAI-compatible endpoint answers it. */
function saying(text: string, stream?: boolean): Response {
  const choice = { index: 0, finish_reason: "stop" };
  const message = { role: "assistant", content: text };
  const id = { id: "said", created: 0, model: "scripted-model" };
  if (!stream)
    return Response.json({
      ...id,
      object: "chat.completion",
      choices: [{ ...choice, message }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    });
  const chunk = {
    ...id,
    object: "chat.completion.chunk",
    choices: [{ ...choice, delta: message }],
  };
  return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, {
    headers: { "content-type": "text/event-stream" },
  });
}

/** `says`: what it says to a request, where the script's own answer won't do. */
export async function serveModel(
  says: (asked: Asked) => string | undefined = () => undefined,
): Promise<ServedModel> {
  const model = scriptedModel();
  const server = createServer(async (req, res) => {
    // CellB in a page reaches the model from the page's origin
    const cors = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "GET, POST, OPTIONS",
    };
    if (req.method === "OPTIONS") {
      res.writeHead(204, cors);
      res.end();
      return;
    }
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const asked = req.method === "POST" && body ? (JSON.parse(String(body)) as Asked) : undefined;
    const said = asked?.messages && says(asked);
    const response =
      said !== undefined
        ? saying(said, asked?.stream)
        : await model.fetch(
            new Request(`http://127.0.0.1${req.url ?? "/"}`, {
              method: req.method,
              headers: Object.entries(req.headers).flatMap(([k, v]) =>
                typeof v === "string" ? [[k, v] as [string, string]] : [],
              ),
              body,
            }),
          );
    res.writeHead(response.status, { ...Object.fromEntries(response.headers), ...cors });
    if (response.body) for await (const c of response.body) res.write(c);
    res.end();
  });
  // an idle connection is kept: closed after 5 seconds, it may go just as a host asks on it again
  server.keepAliveTimeout = 0;
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return {
    model,
    base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}
