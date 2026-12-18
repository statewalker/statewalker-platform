// The agents test application (statewalker/statewalker-root#789): the FSM process fragment on its
// `examples` set with its agent states on the model (`agents: "model"`), what it requires
// (system.l10n, system.workbench) and the scripted stand-in of the model provider (model.ts). Its
// hosts (src/hosts/, wrangler.jsonc, web/) are the platform's, as an application of apps/ has them;
// `node tests/agents/run.ts <host>` runs its scenario there (scenario.ts).

import type { Application } from "@statewalker/core.kernel";
import { ID as FSM } from "@statewalker/fragment.fsm-process/api";
import { ID as L10N } from "@statewalker/system.l10n/api";
import { ID as WORKBENCH } from "@statewalker/system.workbench/api";
import { ID as MODEL } from "./model.ts";

export const agentsApp: Application = {
  id: "org.statewalker.fsm-process.agents.app",
  version: "0.0.0",
  title: "FSM process agents",
  fragments: [L10N, WORKBENCH, FSM, MODEL],
  settings: { [`${FSM}/library`]: "examples", [`${FSM}/agents`]: "model" },
};
