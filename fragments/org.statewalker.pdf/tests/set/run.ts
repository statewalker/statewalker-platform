import { cellbProject, cellbServerScript, freePort, type HostRun, runOnHost, runServer } from "@statewalker/devkit.app.node/hosts";
import { app, root } from "./build.ts";
import { prepare } from "./prepare.ts";
import { measure } from "./measure.ts";
import { mkdirSync, rmSync } from "node:fs";

const [host] = process.argv.slice(2);
const small = process.argv.includes("--small");
const set = await prepare(small);
if (host === "workerd") await runOnHost(app, "workerd", (run) => measure(run, { host, set, small, mark: `${root}workerd/config.capnp`, data: `${root}data/workerd` }));
else if (host === "cellb") {
  await app.buildWorkerd({ devLogin: true });
  const data = `${root}data/cellb`;
  rmSync(data, { recursive: true, force: true });
  mkdirSync(data, { recursive: true });
  const folder = cellbProject(root, `${root}data/cellb-project`, { DEBUG_API: "1" }, app.catalog);
  const port = await freePort();
  await runServer((run: HostRun) => measure(run, { host, set, small, mark: `${folder} ${data}`, data }), "bun", port, process.execPath, [cellbServerScript(), folder, data, String(port)]);
} else throw new Error("usage: node tests/set/run.ts cellb|workerd [--small]");
process.exit(0);
