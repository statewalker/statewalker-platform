// What the agents test application's hosts run: the application and its fragments.

import { newCatalog, withServer } from "@statewalker/core.kernel";
import fsmProcessRuntime from "@statewalker/fragment.fsm-process";
import fsmProcessPackage from "@statewalker/fragment.fsm-process/package.json" with {
  type: "json",
};
import { server as fsmProcessServer } from "@statewalker/fragment.fsm-process/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { agentsApp } from "./application.ts";
import model from "./model.ts";

// the fragment's halves are built apart: its runtime half, its server part, its version
const fsmProcess = withServer(fsmProcessRuntime, fsmProcessServer, {
  version: fsmProcessPackage.version,
});

export const catalog = newCatalog([agentsApp], [l10n, workbench, fsmProcess, model]);
