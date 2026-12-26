// Scanned documents found by their text, on the platform's hosts that load Workers, in the CI matrix
// (.github/workflows/ci.yml, job `apps`):
//
//   node tests/hosts/run.ts workerd|cellb|bun|browser|cloudflare
//
// The test application (build.ts) runs on the host through @statewalker/devkit.app.node/hosts, and
// scenario.ts drives it through its commands. The package is built first (its dist/: node runs this
// without a TypeScript resolver).

import { HOSTS, type Host, runOnHost } from "@statewalker/devkit.app.node/hosts";
import { app } from "./build.ts";
import { scansScenario } from "./scenario.ts";

const host = process.argv[2] as Host;
const hosts = HOSTS.filter((h) => h !== "node");
if (!(hosts as readonly string[]).includes(host))
  throw new Error(`Unknown host "${host}": ${hosts.join(", ")} (Node's own loads no Worker)`);
await runOnHost(app, host, (run) => scansScenario(run));
console.log("\nOK: every step passed");
process.exit(0);
