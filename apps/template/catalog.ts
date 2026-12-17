// What this application's hosts can run: the application and every fragment it names, with their
// languages (one sidecar per fragment and locale), bundled with the Worker.

import { newCatalog } from "@statewalker/core.kernel";
import hello from "@statewalker/fragment.hello";
import l10n from "@statewalker/system.l10n";
import l10nDe from "@statewalker/system.l10n.l10n-de";
import l10nFr from "@statewalker/system.l10n.l10n-fr";
import l10nRu from "@statewalker/system.l10n.l10n-ru";
import workbench from "@statewalker/system.workbench";
import workbenchDe from "@statewalker/system.workbench.l10n-de";
import workbenchFr from "@statewalker/system.workbench.l10n-fr";
import workbenchRu from "@statewalker/system.workbench.l10n-ru";
import { templateApp } from "./application.ts";

export const catalog = newCatalog(
  [templateApp],
  [l10n, workbench, hello, l10nDe, l10nFr, l10nRu, workbenchDe, workbenchFr, workbenchRu],
);
