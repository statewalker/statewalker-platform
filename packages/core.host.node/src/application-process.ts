// SPIKE (statewalker/statewalker-root#1062): one external application's Worker on CellB, in a process
// of its own (./applications.ts starts it): its `process.env`, its globals and its crashes are not
// the platform's. Its configuration and values come over IPC, never in arguments or the environment.
// It listens on a loopback port of its own; the host's front server is what the outside reaches.

import { mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer, STATUS_CODES } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { loadProject } from "@statewalker/cellb/node";
import { type WebSocket as ClientSocket, WebSocketServer } from "ws";

export interface StartMessage {
  /** The wrangler configuration, its paths absolute, its `vars` complete. */
  config: Record<string, unknown>;
  data: string;
  /** The folder `cellb build` wrote, when the application comes from one: the configuration's paths
   * are then relative to it. */
  built?: string;
}
export type Answer = { port: number; unsupported: readonly string[] } | { error: string };

const answer = (a: Answer) => process.send?.(a);

/** The client end of the Worker's WebSocketPair, as its 101 hands it over. */
type WorkerSocket = WebSocket & { accept(): void };

/** A code an endpoint may send: 1005, 1006 and 1015 only say what happened. */
const sendable = (code: number) =>
  (code >= 1000 && code <= 1014 && ![1004, 1005, 1006].includes(code)) ||
  (code >= 3000 && code <= 4999);

function pair(client: ClientSocket, worker: WorkerSocket) {
  worker.addEventListener("message", ({ data }) => client.send(data as string | ArrayBuffer));
  worker.addEventListener("close", ({ code, reason }) =>
    sendable(code) ? client.close(code, reason) : client.close(),
  );
  client.on("message", (data: Buffer, binary) =>
    worker.send(binary ? new Uint8Array(data) : data.toString()),
  );
  client.on("close", (code, reason) => {
    try {
      // a Worker's socket takes 1000 and 3000-4999 only
      if (code === 1000 || code >= 3000) worker.close(code, reason.toString());
      else worker.close();
    } catch {} // closed already
  });
  client.on("error", () => client.terminate());
  worker.accept();
}

async function start({ config, data, built }: StartMessage) {
  // CellB reads a project from a folder: one only this user reads, gone once it is loaded
  const folder = mkdtempSync(join(tmpdir(), "application-"));
  let project: Awaited<ReturnType<typeof loadProject>>;
  try {
    writeFileSync(join(folder, "wrangler.json"), JSON.stringify(config), { mode: 0o600 });
    // CellB takes no values beside a configuration, and knows a build by its cellb.json: the rest of
    // the build is linked beside the completed configuration (#1066)
    if (built)
      for (const name of readdirSync(built))
        if (name !== "wrangler.json") symlinkSync(join(built, name), join(folder, name));
    project = await loadProject(folder, { data });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }

  const server = createServer(async (req, res) => {
    try {
      const headers = new Headers();
      for (let i = 0; i < req.rawHeaders.length; i += 2)
        headers.append(req.rawHeaders[i] as string, req.rawHeaders[i + 1] as string);
      // the client went away (an abandoned long poll): the Worker's request is aborted
      const gone = new AbortController();
      res.on("close", () => gone.abort());
      const bodiless = req.method === "GET" || req.method === "HEAD";
      const response = await project.fetch(
        new Request(`http://${req.headers.host}${req.url}`, {
          method: req.method,
          headers,
          signal: gone.signal,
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

  // WebSockets (statewalker/statewalker-root#1066): the Worker answers 101 with its end of a pair,
  // or refuses with an answer of its own; then messages and closes go both ways.
  const upgrades = new WebSocketServer({ noServer: true, clientTracking: true });
  server.on("upgrade", async (req, socket, head) => {
    socket.on("error", () => socket.destroy());
    try {
      const headers = new Headers();
      for (let i = 0; i < req.rawHeaders.length; i += 2)
        headers.append(req.rawHeaders[i] as string, req.rawHeaders[i + 1] as string);
      const response = (await project.fetch(
        new Request(`http://${req.headers.host}${req.url}`, { headers }),
      )) as Response & { webSocket?: WorkerSocket | null };
      const worker = response.webSocket;
      if (response.status !== 101 || !worker) {
        const body = Buffer.from(await response.arrayBuffer());
        const lines = [`HTTP/1.1 ${response.status} ${STATUS_CODES[response.status] ?? ""}`];
        response.headers.forEach((value, key) => {
          if (!/^(connection|content-length|transfer-encoding)$/.test(key))
            lines.push(`${key}: ${value}`);
        });
        lines.push(`content-length: ${body.length}`, "connection: close");
        socket.write(`${lines.join("\r\n")}\r\n\r\n`);
        return void socket.end(body);
      }
      // the protocol the Worker chose, not ws's own choice (the client's first)
      const chosen = response.headers.get("sec-websocket-protocol");
      if (chosen) req.headers["sec-websocket-protocol"] = chosen;
      else delete req.headers["sec-websocket-protocol"];
      upgrades.handleUpgrade(req, socket, head, (client) => pair(client, worker));
    } catch (e) {
      console.error(e);
      socket.destroy();
    }
  });

  let closing = false;
  const close = async () => {
    if (closing) return;
    closing = true;
    server.close();
    server.closeAllConnections();
    for (const client of upgrades.clients) client.close(1001);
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
