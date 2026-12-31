// The assistant application (statewalker/statewalker-root#847, part of #763): statewalker-platform's
// old apps/assistant rebuilt as fragments on the platform, step by step (#847's table): todos (A1)
// a tally (A2), agent sessions under the user's policy (A3, A4), agent plugins (A6) and agent
// context (A7); its agents on statewalker-ai's harness wherever the host runs it, under the model
// the owner chose (system.agents, statewalker/statewalker-root#942, #945).

import type { Application } from "@statewalker/core.sdk";
import { ID as ASSISTANT } from "@statewalker/fragment.assistant/api";
import { ID as CHAT, ShowSessions, StartChat } from "@statewalker/fragment.chat/api";
import { ID as MCP_SERVERS } from "@statewalker/fragment.mcp-servers/api";
import { ID as PLANNER } from "@statewalker/fragment.planner/api";
import { ShowTally, ID as TALLY } from "@statewalker/fragment.tally/api";
import { ShowTodos, ID as TODOS } from "@statewalker/fragment.todos/api";
import { ID as AGENTS } from "@statewalker/system.agents/api";
import { ID as HELP } from "@statewalker/system.help/api";
import { ID as L10N } from "@statewalker/system.l10n/api";
import { ID as WORKBENCH } from "@statewalker/system.workbench/api";

export const assistantApp: Application = {
  id: "org.statewalker.app.assistant",
  version: "1.0.0",
  title: "Assistant",
  fragments: [L10N, WORKBENCH, HELP, TODOS, TALLY, AGENTS, ASSISTANT, CHAT, MCP_SERVERS, PLANNER],
  // a person may choose a style and an accent of their own (Settings, Appearance)
  branding: { title: "Assistant", accent: "#7c3aed", personal: { styles: true, accent: true } },
  settings: {},
  // its initial layout: the views its page opens, in order (statewalker-platform#340)
  frame: "assistant",
  layout: [
    { command: ShowSessions.id, zone: "column" },
    { command: StartChat.id },
    { command: ShowTodos.id, zone: "aside" },
    { command: ShowTally.id, zone: "aside" },
  ],
};
