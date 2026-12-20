// What the prototype's hosts can run: its application and every fragment it names, the two
// rewritten ones from fragments/ here, the others from the repository (today's API).

import { newCatalog } from "@statewalker/core.kernel";
import notesExport from "@statewalker/fragment.notes-export";
import jobs from "@statewalker/system.jobs";
import jobsTexts from "@statewalker/system.jobs.l10n";
import l10n from "@statewalker/system.l10n";
import l10nTexts from "@statewalker/system.l10n.l10n";
import workbench from "@statewalker/system.workbench";
import workbenchTexts from "@statewalker/system.workbench.l10n";
import { declarationApp } from "./application.ts";
import hello from "./fragments/org.statewalker.hello/src/index.ts";
import notes from "./fragments/org.statewalker.notes/src/index.ts";

export const catalog = newCatalog(
  [declarationApp],
  [l10n, workbench, jobs, hello, notes, notesExport, l10nTexts, workbenchTexts, jobsTexts],
);
