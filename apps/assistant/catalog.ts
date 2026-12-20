// What the Assistant application's hosts can run: the application, every fragment it names (and
// those it offers to add while it runs), with their languages (one translation sidecar per
// fragment, with every locale), bundled with the Worker.

import { newCatalog } from "@statewalker/core.kernel";
import assistant from "@statewalker/fragment.assistant";
import modelProxy from "@statewalker/fragment.model-proxy";
import planner from "@statewalker/fragment.planner";
import tally from "@statewalker/fragment.tally";
import todos from "@statewalker/fragment.todos";
import agents from "@statewalker/system.agents";
import l10n from "@statewalker/system.l10n";
import l10nTexts from "@statewalker/system.l10n.l10n";
import workbench from "@statewalker/system.workbench";
import workbenchTexts from "@statewalker/system.workbench.l10n";
import { assistantApp } from "./application.ts";

export const catalog = newCatalog(
  [assistantApp],
  [
    assistant,
    agents,
    modelProxy,
    planner,
    tally,
    todos,
    l10n,
    workbench,
    l10nTexts,
    workbenchTexts,
  ],
);
