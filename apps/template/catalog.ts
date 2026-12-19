// What this application's hosts can run: the application and every fragment it names, with their
// languages (one translation sidecar per fragment, with every locale), bundled with the Worker.

import { newCatalog } from "@statewalker/core.kernel";
import hello from "@statewalker/fragment.hello";
import jobs from "@statewalker/system.jobs";
import jobsTexts from "@statewalker/system.jobs.l10n";
import l10n from "@statewalker/system.l10n";
import l10nTexts from "@statewalker/system.l10n.l10n";
import workbench from "@statewalker/system.workbench";
import workbenchTexts from "@statewalker/system.workbench.l10n";
import { templateApp } from "./application.ts";

export const catalog = newCatalog(
  [templateApp],
  [l10n, workbench, jobs, hello, l10nTexts, workbenchTexts, jobsTexts],
);
