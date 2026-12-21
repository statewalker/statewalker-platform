// What the Assistant application's hosts can run: the application, every fragment it names (and
// those it offers to add while it runs), with their languages (one translation sidecar per
// fragment, with every locale), bundled with the Worker.

import { newCatalog, withServer } from "@statewalker/core.kernel";
import assistant from "@statewalker/fragment.assistant";
import planner from "@statewalker/fragment.planner";
import tally from "@statewalker/fragment.tally";
import todos from "@statewalker/fragment.todos";
import agentsRuntime from "@statewalker/system.agents";
import agentsPackage from "@statewalker/system.agents/package.json" with { type: "json" };
import { server as agentsServer } from "@statewalker/system.agents/server";
import l10n from "@statewalker/system.l10n";
import l10nTexts from "@statewalker/system.l10n/l10n";
import workbench from "@statewalker/system.workbench";
import workbenchTexts from "@statewalker/system.workbench/l10n";
import { assistantApp } from "./application.ts";

// system.agents' halves are built apart: its runtime half, its server part, its version
const agents = withServer(agentsRuntime, agentsServer, { version: agentsPackage.version });

export const catalog = newCatalog(
  [assistantApp],
  [assistant, agents, planner, tally, todos, l10n, workbench, l10nTexts, workbenchTexts],
);
