// The wiki's background re-index on the platform's hosts (statewalker/statewalker-root#883), in the
// CI matrix (.github/workflows/ci.yml, job `apps`):
//
//   node tests/hosts/run.ts node|workerd|cellb|bun|browser|cloudflare
//
// The test application (build.ts) runs on the host through @statewalker/devkit.app-shell.node/
// hosts, and scenario.ts drives it through its commands. The wiki's package is built first
// (its dist/: node runs this without a TypeScript resolver).

import { HOSTS, type Host, runOnHost } from "@statewalker/devkit.app-shell.node/hosts";
import { app } from "./build.ts";
import { wikiScenario } from "./scenario.ts";

const host = process.argv[2] as Host;
if (!(HOSTS as readonly string[]).includes(host))
  throw new Error(`Unknown host "${host}": ${HOSTS.join(", ")}`);
await runOnHost(app, host, (run) => wikiScenario(run));
console.log("\nOK: every step passed");
process.exit(0);
