// The prototype's scenario on a host (@statewalker/devkit.app-shell.node/hosts):
//   node scripts/run.ts node|workerd|cellb

import { HOSTS, type Host, runOnHost } from "@statewalker/devkit.app-shell.node/hosts";
import { app } from "./build.ts";
import { scenario } from "./scenario.ts";

const [host = "node"] = process.argv.slice(2);
if (!(HOSTS as readonly string[]).includes(host))
  throw new Error(`Unknown host "${host}": ${HOSTS.join(", ")}`);
await runOnHost(app, host as Host, (run) => scenario(run));
console.log(`\nOK on ${host}: every step passed`);
