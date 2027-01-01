// The kitchen sink on its hosts (@statewalker/devkit.app.node/hosts):
//   `node scripts/run.ts node|workerd|cellb|browser`  its fragments used together
//            (scripts/scenario.ts); in the browser, then its page (scripts/page.ts): a new
//            workspace's samples, each opened in its viewer
//   `node scripts/run.ts views [write]`  every view and dialog of its menus, looked at on a desktop
//            and a phone (scripts/views.ts)
//   `node scripts/run.ts users [cellb|workerd]`  three users at once, each in an application of
//            their own, everything named the same (scripts/users.ts)
//   `node scripts/run.ts accounts [cellb|workerd]`  two accounts at once, each in the notes, the code
//            studio and the kitchen sink, side by side on one server (scripts/users.ts)
//   `node scripts/run.ts serve [node|cellb|browser] [port]`  its page for a person
//   `node scripts/run.ts screenshots`  its views on the browser host, at deviceScaleFactor 2, into
//            tests/screenshots/
//   `node scripts/run.ts styles`  its page in every named style, light and dark, on a desktop and a
//            phone, into data/styles/ (not kept), to compare them

import {
  HOSTS,
  type Host,
  pageScreenshots,
  runOnHost,
  serve,
  styleShots,
} from "@statewalker/devkit.app.node/hosts";
import { app, applicationsApp } from "./build.ts";
import { inStyle, pageChecks, SHOTS } from "./page.ts";
import { kitchenSinkSteps } from "./scenario.ts";
import { THREE_USERS, TWO_ACCOUNTS, usersScenario } from "./users.ts";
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
} else if (command === "users" || command === "accounts") {
  process.env.STATEWALKER_SCRIPTS = "on";
  const host = process.argv[3] ?? "cellb";
  if (host !== "cellb" && host !== "workerd") throw new Error(`Not on "${host}": cellb or workerd`);
  const [on, places] = command === "users" ? [app, THREE_USERS] : [applicationsApp(), TWO_ACCOUNTS];
  await runOnHost(on, host, (run) => usersScenario(run, `${on.root}data/${host}`, places));
  console.log("\nOK: every step passed");
} else if (command === "serve") await serve(app, kind, Number(port));
else if (command === "views") {
  await viewsRun(app, kind === "write");
  // the local host's timers would keep the process
  process.exit();
} else if (command === "screenshots") await pageScreenshots(app, SHOTS);
else if (command === "styles")
  await pageScreenshots(app, styleShots("alice/welcome", inStyle), `${app.root}data/styles`);
else
  throw new Error(
    `Unknown command "${command}": ${HOSTS.join(", ")}, users, accounts, views, serve, screenshots or styles`,
  );
