// What the agents test application's hosts run: the application and its fragments.

import { newCatalog } from "@statewalker/core.kernel";
import fsmProcess from "@statewalker/fragment.fsm-process";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { agentsApp } from "./application.ts";
import model from "./model.ts";

export const catalog = newCatalog([agentsApp], [l10n, workbench, fsmProcess, model]);
