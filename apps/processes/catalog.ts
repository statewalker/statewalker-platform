// What the Processes application's hosts can run: the application, every fragment it names (and
// those it offers to add while it runs), with their languages (one translation sidecar per
// fragment, with every locale), bundled with the Worker.
import { newCatalog, withServer } from "@statewalker/core.sdk";
import fsmProcessRuntime from "@statewalker/fragment.fsm-process";
import fsmProcessTexts from "@statewalker/fragment.fsm-process/l10n";
import fsmProcessPackage from "@statewalker/fragment.fsm-process/package.json" with {
  type: "json",
};
import { server as fsmProcessServer } from "@statewalker/fragment.fsm-process/server";
import helpRuntime from "@statewalker/system.help";
import helpTexts from "@statewalker/system.help/l10n";
import helpPackage from "@statewalker/system.help/package.json" with { type: "json" };
import { server as helpServer } from "@statewalker/system.help/server";
import jobs from "@statewalker/system.jobs";
import jobsTexts from "@statewalker/system.jobs/l10n";
import l10n from "@statewalker/system.l10n";
import l10nTexts from "@statewalker/system.l10n/l10n";
import workbench from "@statewalker/system.workbench";
import workbenchTexts from "@statewalker/system.workbench/l10n";
import { processExamplesApp, processesApp } from "./application.ts";

// the FSM process fragment's halves are built apart: its runtime half, its server part, its version
const fsmProcess = withServer(fsmProcessRuntime, fsmProcessServer, {
  version: fsmProcessPackage.version,
});
// so are the help's
const help = withServer(helpRuntime, helpServer, { version: helpPackage.version });

export const catalog = newCatalog(
  [processesApp, processExamplesApp],
  [
    fsmProcess,
    jobs,
    l10n,
    workbench,
    help,
    fsmProcessTexts,
    jobsTexts,
    l10nTexts,
    workbenchTexts,
    helpTexts,
  ],
);
