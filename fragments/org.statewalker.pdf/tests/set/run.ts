// The set of PDFs (prepare.ts) through text extraction, recognition, the indexes and the search:
//
//   node tests/set/run.ts cellb|workerd [--small]     measured, step by step (measure.ts); some
//                                                     minutes for the small set, longer for the whole
//   node tests/set/run.ts <host> --subset             a few files, on any host but Node's own
//                                                     (subset.ts); in the CI matrix
//
// The package and those it uses are built first (their dist/), as for ../hosts/run.ts.

import { mkdirSync, rmSync } from "node:fs";
import {
  cellbProject,
  cellbServerScript,
  freePort,
  HOSTS,
  type Host,
  runOnHost,
  runServer,
} from "@statewalker/devkit.app.node/hosts";
import { app, root } from "./build.ts";
import { measure } from "./measure.ts";
import { prepare } from "./prepare.ts";
import { subset } from "./subset.ts";

const host = process.argv[2] as Host;
const has = (flag: string) => process.argv.includes(flag);
const hosts = HOSTS.filter((h) => h !== "node");
if (!hosts.some((h) => h === host))
  throw new Error(`Unknown host "${host}": ${hosts.join(", ")} (Node's own loads no Worker)`);

if (has("--subset")) {
  const set = await prepare(true);
  await runOnHost(app, host, (run) => subset(run, set, has("--write")));
} else {
  const small = has("--small");
  const set = await prepare(small);
  const data = `${root}data/${host}`;
  if (host === "workerd") {
    const mark = `${root}workerd/config.capnp`;
    await runOnHost(app, host, (run) => measure(run, { host, set, small, mark, data }));
  } else if (host === "cellb") {
    // in a process of its own, to measure nothing else
    await app.buildWorkerd({ devLogin: true });
    rmSync(data, { recursive: true, force: true });
    mkdirSync(data, { recursive: true });
    const project = `${root}data/cellb-project`;
    const folder = cellbProject(root, project, { DEBUG_API: "1" }, app.catalog);
    const port = await freePort();
    await runServer(
      (run) => measure(run, { host, set, small, mark: `${data}\0`, data }),
      "bun", // the runner's name for a CellB server
      port,
      process.execPath,
      [cellbServerScript(), folder, data, String(port)],
    );
  } else throw new Error("Measured on cellb and workerd only");
}
console.log("\nOK");
process.exit(0);
