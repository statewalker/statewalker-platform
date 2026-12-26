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

export async function serveModel(): Promise<ServedModel> {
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
    const response = await model.fetch(
      new Request(`http://127.0.0.1${req.url ?? "/"}`, {
        method: req.method,
        headers: Object.entries(req.headers).flatMap(([k, v]) =>
          typeof v === "string" ? [[k, v] as [string, string]] : [],
        ),
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      }),
    );
    res.writeHead(response.status, { ...Object.fromEntries(response.headers), ...cors });
    if (response.body) for await (const c of response.body) res.write(c);
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return {
    model,
    base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => void server.close(),
  };
}
