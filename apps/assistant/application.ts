// The assistant application (statewalker/statewalker-root#847, part of #763): statewalker-platform's
// old apps/assistant rebuilt as fragments on the platform, step by step (#847's table): todos (A1)
// a tally (A2) agent sessions under the user's policy (A3, A4) the model proxy (A5), agent plugins (A6) and agent context (A7);
// its agents on statewalker-ai's harness wherever the host runs it (system.agents, statewalker/statewalker-root#942).

import type { Application } from "@statewalker/core.kernel";
import { ID as ASSISTANT, ShowChat } from "@statewalker/fragment.assistant/api";
import { ID as MODEL_PROXY } from "@statewalker/fragment.model-proxy/api";
import { ID as PLANNER } from "@statewalker/fragment.planner/api";
import { ShowTally, ID as TALLY } from "@statewalker/fragment.tally/api";
import { ShowTodos, ID as TODOS } from "@statewalker/fragment.todos/api";
import { ID as AGENTS } from "@statewalker/system.agents/api";
import { ID as L10N } from "@statewalker/system.l10n/api";
import { ID as WORKBENCH } from "@statewalker/system.workbench/api";

export const assistantApp: Application = {
  id: "org.statewalker.app.assistant",
  version: "1.0.0",
  title: "Assistant",
  fragments: [L10N, WORKBENCH, TODOS, TALLY, AGENTS, ASSISTANT, MODEL_PROXY, PLANNER],
  branding: { title: "Assistant", accent: "#7c3aed" },
  settings: {},
  // its initial layout: the views its page opens, in order (statewalker-platform#340)
  layout: [
    { command: ShowChat.id },
    { command: ShowTodos.id, zone: "aside" },
    { command: ShowTally.id, zone: "aside" },
  ],
};
