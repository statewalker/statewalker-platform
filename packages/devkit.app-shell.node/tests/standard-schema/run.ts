// Standard Schema on the platform's hosts (statewalker/statewalker-root#1031), in the CI matrix
// (.github/workflows/ci.yml, job `apps`):
//
//   node tests/standard-schema/run.ts node|workerd|cloudflare   (in packages/devkit.app-shell.node)
//
// The test application (build.ts) runs on the host through @statewalker/devkit.app-shell.node/
// hosts, and scenario.ts drives it through its commands.

import { runOnHost } from "@statewalker/devkit.app-shell.node/hosts";
import { app } from "./build.ts";
import { standardSchemaScenario } from "./scenario.ts";

const HOSTS = ["node", "workerd", "cloudflare"] as const;
const host = process.argv[2] as (typeof HOSTS)[number];
if (!HOSTS.includes(host)) throw new Error(`Unknown host "${host}": ${HOSTS.join(", ")}`);
await runOnHost(app, host, (run) => standardSchemaScenario(run));
console.log("\nOK: every step passed");
process.exit(0);
