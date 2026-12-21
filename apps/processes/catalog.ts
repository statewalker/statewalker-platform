// What the Processes application's hosts can run: the application, every fragment it names (and
// those it offers to add while it runs), with their languages (one translation sidecar per
// fragment, with every locale), bundled with the Worker.

import { newCatalog } from "@statewalker/core.kernel";
import fsmProcess from "@statewalker/fragment.fsm-process";
import fsmProcessTexts from "@statewalker/fragment.fsm-process/l10n";
import jobs from "@statewalker/system.jobs";
import jobsTexts from "@statewalker/system.jobs/l10n";
import l10n from "@statewalker/system.l10n";
import l10nTexts from "@statewalker/system.l10n/l10n";
import workbench from "@statewalker/system.workbench";
import workbenchTexts from "@statewalker/system.workbench/l10n";
import { processExamplesApp, processesApp } from "./application.ts";

export const catalog = newCatalog(
  [processesApp, processExamplesApp],
  [fsmProcess, jobs, l10n, workbench, fsmProcessTexts, jobsTexts, l10nTexts, workbenchTexts],
);
