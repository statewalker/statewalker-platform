// What the agents test application's hosts run: the application and its fragments.
import { newCatalog } from "@statewalker/core.kernel";
import assistant from "@statewalker/fragment.assistant";
import files from "@statewalker/system.files";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import agents from "../../src/index.ts";
import { agentsApp, toolsApp } from "./application.ts";
import probe from "./probe/index.ts";

export const catalog = newCatalog(
  [agentsApp, toolsApp],
  [l10n, workbench, files, agents, assistant, probe],
);
