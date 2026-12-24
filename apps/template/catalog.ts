// What this application's hosts can run: the application and every fragment it names, with their
// languages (one translation sidecar per fragment, with every locale), bundled with the Worker.
import { newCatalog, withServer } from "@statewalker/core.sdk";
import helloRuntime from "@statewalker/fragment.hello";
import helloPackage from "@statewalker/fragment.hello/package.json" with { type: "json" };
import { server as helloServer } from "@statewalker/fragment.hello/server";
import helpRuntime from "@statewalker/system.help";
import helpTexts from "@statewalker/system.help/l10n";
import helpPackage from "@statewalker/system.help/package.json" with { type: "json" };
import { server as helpServer } from "@statewalker/system.help/server";
import jobs from "@statewalker/system.jobs";
import jobsTexts from "@statewalker/system.jobs/l10n";
import l10n from "@statewalker/system.l10n";
import l10nTexts from "@statewalker/system.l10n/l10n";
import members from "@statewalker/system.members";
import membersTexts from "@statewalker/system.members/l10n";
import workbench from "@statewalker/system.workbench";
import workbenchTexts from "@statewalker/system.workbench/l10n";
import { templateApp } from "./application.ts";

// hello's halves are built apart: its runtime half, its server part, its version
const hello = withServer(helloRuntime, helloServer, { version: helloPackage.version });
// so are the help's
const help = withServer(helpRuntime, helpServer, { version: helpPackage.version });

export const catalog = newCatalog(
  [templateApp],
  [
    l10n,
    workbench,
    help,
    jobs,
    members,
    hello,
    l10nTexts,
    workbenchTexts,
    helpTexts,
    jobsTexts,
    membersTexts,
  ],
);
