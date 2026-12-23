// SPIKE (statewalker/statewalker-root#1062): one external application's Worker on CellB, in a process
// of its own (./applications.ts starts it): its `process.env`, its globals and its crashes are not
// the platform's. Its configuration and values come over IPC, never in arguments or the environment.
// It listens on a loopback port of its own; the host's front server is what the outside reaches.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { withUpgrade } from "@statewalker/cellb";
import { loadProject } from "@statewalker/cellb/node";
import { type WebSocket, WebSocketServer } from "ws";

export interface StartMessage {
  /** The wrangler configuration, its paths absolute, its `vars` complete. */
  config: Record<string, unknown>;
  data: string;
}
export type Answer = { port: number; unsupported: readonly string[] } | { error: string };

interface WorkerSocket {
  accept(): void;
  send(data: string | ArrayBuffer): void;
  close(code?: number, reason?: string): void;
  addEventListener(
    type: "message" | "close",
    listener: (event: { data?: unknown; code?: number; reason?: string }) => void,
  ): void;
}

/** A close code as `close()` takes it: 1000 or an application's own. */
const closeCode = (code = 1000) => (code >= 3000 && code <= 4999 ? code : 1000);

function splice(client: WebSocket, worker: WorkerSocket) {
  client.on("message", (data: Buffer, binary: boolean) =>
    worker.send(binary ? (new Uint8Array(data).buffer as ArrayBuffer) : data.toString()),
  );
  client.on("close", (code, reason) => worker.close(closeCode(code), reason.toString()));
  client.on("error", () => client.terminate());
  worker.addEventListener("message", ({ data }) =>
    client.send(data instanceof ArrayBuffer ? Buffer.from(data) : (data as string)),
  );
  worker.addEventListener("close", ({ code, reason }) => client.close(closeCode(code), reason));
}

const answer = (a: Answer) => process.send?.(a);

async function start({ config, data }: StartMessage) {
  // CellB reads a project from a folder: one only this user reads, gone once it is loaded
  const folder = mkdtempSync(join(tmpdir(), "application-"));
  let project: Awaited<ReturnType<typeof loadProject>>;
  try {
    writeFileSync(join(folder, "wrangler.json"), JSON.stringify(config), { mode: 0o600 });
    project = await loadProject(folder, { data });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }

  const server = createServer(async (req, res) => {
    try {
      const headers = new Headers();
      for (let i = 0; i < req.rawHeaders.length; i += 2)
        headers.append(req.rawHeaders[i] as string, req.rawHeaders[i + 1] as string);
      const bodiless = req.method === "GET" || req.method === "HEAD";
      const response = await project.fetch(
        new Request(`http://${req.headers.host}${req.url}`, {
          method: req.method,
          headers,
          ...(bodiless ? {} : { body: Readable.toWeb(req) as ReadableStream, duplex: "half" }),
        } as RequestInit),
      );
      const out: Record<string, string | string[]> = {};
      response.headers.forEach((value, key) => {
        if (key !== "set-cookie") out[key] = value;
      });
      const cookies = response.headers.getSetCookie();
      if (cookies.length) out["set-cookie"] = cookies;
      res.writeHead(response.status, out);
      if (!response.body) return void res.end();
      for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>)
        res.write(chunk);
      res.end();
    } catch (e) {
      console.error(e);
      if (!res.headersSent) res.writeHead(500, { "content-type": "text/plain" });
      res.end();
    }
  });

  // WebSockets (#1065): the Worker's end of its 101 answer, joined with the client's
  const wss = new WebSocketServer({ noServer: true });
  server.on("upgrade", async (req, socket, head) => {
    const refuse = (status: number) =>
      socket.end(`HTTP/1.1 ${status} Refused\r\nconnection: close\r\n\r\n`);
    socket.on("error", () => socket.destroy());
    try {
      const headers = new Headers();
      for (let i = 0; i < req.rawHeaders.length; i += 2)
        headers.append(req.rawHeaders[i] as string, req.rawHeaders[i + 1] as string);
      const answer = (await project.fetch(
        withUpgrade(new Request(`http://${req.headers.host}${req.url}`, { headers }), "websocket"),
      )) as Response & { webSocket?: WorkerSocket | null };
      const worker = answer.webSocket;
      if (answer.status !== 101 || !worker) return void refuse(answer.status);
      worker.accept();
      wss.handleUpgrade(req, socket, head, (client) => splice(client, worker));
    } catch (e) {
      console.error(e);
      refuse(500);
    }
  });

  let closing = false;
  const close = async () => {
    if (closing) return;
    closing = true;
    server.close();
    server.closeAllConnections();
    for (const client of wss.clients) client.terminate();
    await project.close();
    process.exit(0);
  };
  process.on("SIGTERM", close);
  process.on("SIGINT", close);
  process.on("disconnect", close); // the host went: never left behind
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  answer({ port: (server.address() as AddressInfo).port, unsupported: project.unsupported });
}

process.once("message", (m) => {
  start(m as StartMessage).catch((e) => {
    answer({ error: String((e as Error)?.message ?? e) });
    process.exitCode = 1;
    process.disconnect?.();
  });
});
