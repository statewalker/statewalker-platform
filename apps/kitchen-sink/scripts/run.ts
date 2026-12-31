// The kitchen sink on its hosts (@statewalker/devkit.app.node/hosts):
//   `node scripts/run.ts node|workerd|cellb|browser`  its fragments used together
//            (scripts/scenario.ts); in the browser, then its page (scripts/page.ts): a new
//            workspace's samples, each opened in its viewer
//   `node scripts/run.ts views [write]`  every view and dialog of its menus, looked at on a desktop
//            and a phone (scripts/views.ts)
//   `node scripts/run.ts serve [node|cellb|browser] [port]`  its page for a person
//   `node scripts/run.ts screenshots`  its views on the browser host, at deviceScaleFactor 2, into
//            tests/screenshots/

import {
  HOSTS,
  type Host,
  pageScreenshots,
  runOnHost,
  serve,
} from "@statewalker/devkit.app.node/hosts";
import { app } from "./build.ts";
import { pageChecks, SHOTS } from "./page.ts";
import { kitchenSinkSteps } from "./scenario.ts";
import { viewsRun } from "./views.ts";

const [command = "serve", kind = "node", port = "8080"] = process.argv.slice(2);
if ((HOSTS as readonly string[]).includes(command)) {
  // on CellB on Node, scripts are the operator's to turn on
  process.env.STATEWALKER_SCRIPTS = "on";
  await runOnHost(app, command as Host, async (run) => {
    await kitchenSinkSteps(run);
    if (run.page) await pageChecks(run.page);
  });
  console.log("\nOK: every step passed");
} else if (command === "serve") await serve(app, kind, Number(port));
else if (command === "views") {
  await viewsRun(app, kind === "write");
  // the local host's timers would keep the process
  process.exit();
} else if (command === "screenshots") await pageScreenshots(app, SHOTS);
else
  throw new Error(`Unknown command "${command}": ${HOSTS.join(", ")}, views, serve or screenshots`);
