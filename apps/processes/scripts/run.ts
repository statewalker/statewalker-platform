// The processes application on its hosts (@statewalker/devkit.app-shell.node/hosts):
//   `node scripts/run.ts node|workerd|cloudflare|cellb|bun|browser`  the FSM process explorer's
//            and debugger's tests on the host (scripts/processes.ts `processesSteps`), through its
//            edge and view hub; in the browser, then the page driven by clicks
//            (`processesPageChecks`)
//   `node scripts/run.ts serve [node|cellb|browser] [port]`  its page for a person

import { HOSTS, type Host, runOnHost, serve } from "@statewalker/devkit.app-shell.node/hosts";
import { app, root } from "./build.ts";
import { processesPageChecks, processesSteps } from "./processes.ts";

const [command = "serve", kind = "node", port = "8080"] = process.argv.slice(2);
if ((HOSTS as readonly string[]).includes(command)) {
  await runOnHost(app, command as Host, async (run) => {
    console.log(
      "\nThe processes application: the FSM process explorer's tests (statewalker-root#792)",
    );
    await processesSteps({
      rt: (name, method, ...args) => run.api("runtime", name, method, ...args),
      connect: (runtime) => run.connect(runtime),
      restart: run.restart,
      ...(run.edge ? { edge: run.edge } : {}),
      show: (label, value) => console.log(`   ${label}: ${JSON.stringify(value)}`),
    });
    if (run.page) await processesPageChecks(run.page.browser, run.page.origin, `${root}data/`);
  });
  console.log("\nOK: every step passed");
} else if (command === "serve") await serve(app, kind, Number(port));
else throw new Error(`Unknown command "${command}": ${HOSTS.join(", ")} or serve`);
