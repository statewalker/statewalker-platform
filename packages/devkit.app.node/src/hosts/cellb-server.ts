// CellB serving an application's Worker over HTTP, in a process of its own:
// `bun cellb-server.js <project folder> <data dir> <port>` (or `node …`). Every request goes
// to the project's `fetch` unchanged; a WebSocket upgrade (/ws/runtime|events|storage/<name>) is
// answered by the Worker's 101 and its socket bridged to the client's. SIGTERM or SIGINT closes
// the project (its objects, their databases) and ends the process: the data directory stays, so a
// process started again over it wakes every object from storage.
//
// `runOnHost(app, "bun", …)` (./run.ts) runs an application's scenario against it on Bun, a process
// restart as the sleep (statewalker/statewalker-root#738); apps/files' tests/cellb-server.test.ts
// checks it. Moved from apps/platform-model's scripts/ (statewalker-platform#338).

import { createServer } from "node:http";
import { loadProject, PRIVATE_NETWORK } from "@statewalker/cellb/node";
import { socketPort, tellVisitor } from "@statewalker/core.host";
import { acceptWebSocket, bridge } from "../ws-server.js";

const [folder, data, port = "8797"] = process.argv.slice(2);
if (!folder || !data) throw new Error("usage: cellb-server.ts <project folder> <data dir> [port]");

// what `canTake` answers with: the free space of the disk that holds the objects
process.env.STATEWALKER_DATA ??= data;

// a model or a service on this machine is reached too: the default allows public addresses only
const project = await loadProject(folder, { data, network: PRIVATE_NETWORK });
if (project.unsupported.length) console.log("cellb unsupported:", project.unsupported);

const sockets = new Set<{ close(): void }>();

const server = createServer(async (req, res) => {
  try {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
    tellVisitor(headers, req.socket.remoteAddress, process.env.TRUSTED_PROXIES);
    const response = await project.fetch(
      new Request(`http://${req.headers.host ?? "local"}${req.url ?? "/"}`, {
        method: req.method,
        headers,
        body: req.method === "GET" || req.method === "HEAD" ? undefined : Buffer.concat(chunks),
      }),
    );
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (e) {
    res.writeHead(500, { "content-type": "text/plain" }).end(String(e));
  }
});

server.on("upgrade", async (req, socket) => {
  const headers = new Headers({ Upgrade: "websocket" });
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
  const res = (await project
    .fetch(new Request(`http://${req.headers.host ?? "local"}${req.url ?? "/"}`, { headers }))
    .catch(() => undefined)) as
    | (Response & { webSocket?: WebSocket & { accept(): void } })
    | undefined;
  const ws = res?.webSocket;
  if (res?.status !== 101 || !ws) {
    socket.end(`HTTP/1.1 ${res?.status ?? 500} Refused\r\n\r\n`);
    return;
  }
  ws.accept();
  const runtime = socketPort(ws);
  let unbridge = () => {};
  const page = acceptWebSocket(req, socket, () => {
    unbridge();
    sockets.delete(ws);
    ws.close();
  });
  sockets.add(ws);
  // the Worker closes its end (the runtime went to sleep): the client's closes too
  ws.addEventListener("close", () => page.close());
  unbridge = bridge(page, runtime);
});

let closing = false;
const shutdown = async () => {
  if (closing) return;
  closing = true;
  for (const ws of sockets) ws.close();
  server.close();
  await project.close();
  process.exit(0);
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

await new Promise<void>((r) => server.listen(Number(port), "127.0.0.1", r));
console.log(`cellb-server: http://127.0.0.1:${port}/`);
