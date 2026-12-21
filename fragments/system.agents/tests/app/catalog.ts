// What the agents test application's hosts run: the application and its fragments.
import { newCatalog, withServer } from "@statewalker/core.kernel";
import assistantRuntime from "@statewalker/fragment.assistant";
import { server as assistantServer } from "@statewalker/fragment.assistant/server";
import files from "@statewalker/system.files";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import agents from "../../src/index.ts";
import { agentsApp, toolsApp } from "./application.ts";
import probe from "./probe/index.ts";

// the assistant's runtime half and its server part, built apart: paired
const assistant = withServer(assistantRuntime, assistantServer);

export const catalog = newCatalog(
  [agentsApp, toolsApp],
  [l10n, workbench, files, agents, assistant, probe],
);
