// The files application on its hosts (@statewalker/devkit.app-shell.node/hosts):
//   `node scripts/run.ts node|workerd|cloudflare|cellb|bun|browser`  its part of the cross-host
//            scenario (scripts/scenario.ts: an S3 bucket as a project, when S3_TEST_ENDPOINT or a
//            local RustFS answers); in the browser, then its page driven by clicks (scripts/page.ts)
//   `node scripts/run.ts serve [node|cellb|browser] [port]`  its page for a person (the old
//            apps/files' data carried over at its origin: `serve browser 4173`)

import { HOSTS, type Host, runOnHost, serve } from "@statewalker/devkit.app-shell.node/hosts";
import { app } from "./build.ts";
import { filesScenario } from "./scenario.ts";

const [command = "serve", kind = "node", port = "8080"] = process.argv.slice(2);
if ((HOSTS as readonly string[]).includes(command)) {
  await runOnHost(app, command as Host, async (run) => {
    await filesScenario(run);
    if (run.page) {
      const { filesPageChecks } = await import("./page.ts");
      await filesPageChecks(run.connect, run.page);
    }
  });
  console.log("\nOK: every step passed");
} else if (command === "serve") await serve(app, kind, Number(port));
else throw new Error(`Unknown command "${command}": ${HOSTS.join(", ")} or serve`);
