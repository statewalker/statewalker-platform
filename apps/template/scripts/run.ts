// The template on its hosts (@statewalker/devkit.app-shell.node/hosts):
//   `node scripts/run.ts node|workerd|cloudflare|cellb|bun|browser`  its part of the cross-host
//            scenario (scripts/scenario.ts) on that host
//   `node scripts/run.ts serve [node|cellb|browser] [port]`  its page for a person: node, the app
//            runtime in this process, its objects kept in data/serve-node (a restart keeps them);
//            browser, only the files: the tab runs the app runtime itself (CellB, ?host=browser)

import { HOSTS, type Host, runOnHost, serve } from "@statewalker/devkit.app-shell.node/hosts";
import { app } from "./build.ts";
import { templateScenario } from "./scenario.ts";

const [command = "serve", kind = "node", port = "8080"] = process.argv.slice(2);
if ((HOSTS as readonly string[]).includes(command)) {
  await runOnHost(app, command as Host, (run) => templateScenario(run));
  console.log("\nOK: every step passed");
} else if (command === "serve") await serve(app, kind, Number(port));
else throw new Error(`Unknown command "${command}": ${HOSTS.join(", ")} or serve`);
