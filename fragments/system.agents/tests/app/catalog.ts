// What the agents test application's hosts run: the application and its fragments.
import { newCatalog, withServer } from "@statewalker/core.kernel";
import assistant from "@statewalker/fragment.assistant";
import filesRuntime from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import agents from "../../src/index.ts";
import { agentsApp, toolsApp } from "./application.ts";
import probe from "./probe/index.ts";

// the fragments built in halves (a runtime half, a `./server` entry), paired
const files = withServer(filesRuntime, filesServer);

export const catalog = newCatalog(
  [agentsApp, toolsApp],
  [l10n, workbench, files, agents, assistant, probe],
);
