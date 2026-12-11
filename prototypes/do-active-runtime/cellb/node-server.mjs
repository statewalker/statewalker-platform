// CellB on Node: a fragment host with the three projects, over HTTP. Hibernation is turned on by
// the host itself: loadProject and createFragmentHost (0.24.2) take no hibernateAfterMs, so this
// sweeps each project's runtime with hibernateIdle(HIBERNATE_MS), as hibernateAfterMs would.
import { createServer } from "node:http";
import { createFragmentHost } from "@statewalker/cellb/node";

const DATA = process.env.DATA;
const PORT = Number(process.env.PORT ?? 8795);
const HIBERNATE_MS = Number(process.env.HIBERNATE_MS ?? 1000);
const APP = "org.example.app";
const t0 = Date.now();
const host = createFragmentHost({ data: DATA });
const added = {};
added[APP] = await host.add(APP, new URL("./app/", import.meta.url).pathname);
added["org.example.files"] = await host.add("org.example.files", new URL("./files/", import.meta.url).pathname, { entry: "INSTANCE" });
added["org.example.markdown"] = await host.add("org.example.markdown", new URL("./markdown/", import.meta.url).pathname, { entry: "INSTANCE" });
const startMs = Date.now() - t0;
let slept = 0;
// ctx.abort() in an object reaches the process as an unhandled rejection (it crashed the host in
// the first run); kept alive here so the probes can go on, and counted.
const unhandled = [];
process.on("unhandledRejection", (e) => unhandled.push(String(e?.message ?? e).slice(0, 200)));
if (HIBERNATE_MS > 0)
  setInterval(() => {
    for (const id of host.ids()) slept += host.project(id)?.runtime.hibernateIdle(HIBERNATE_MS) ?? 0;
  }, Math.max(100, HIBERNATE_MS / 2)).unref();

createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  if (req.url === "/__host") {
    res.end(JSON.stringify({ startMs, slept, unhandled, unsupported: Object.fromEntries(Object.entries(added).map(([k, v]) => [k, v.unsupported])) }));
    return;
  }
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const r = await host.fetch(
    new Request(`http://local/fragments/${APP}${req.url}`, { method: req.method, body: req.method === "GET" ? undefined : body }),
  );
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(Buffer.from(await r.arrayBuffer()));
}).listen(PORT, "127.0.0.1", () => console.log(`listening ${PORT} startMs=${startMs}`));
