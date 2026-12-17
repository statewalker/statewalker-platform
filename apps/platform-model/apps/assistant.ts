// The assistant application (statewalker/statewalker-root#847, part of #763): statewalker-platform's
// old apps/assistant rebuilt as fragments on the platform, step by step (#847's table): todos (A1)
// a tally (A2) and agent sessions under the user's policy (A3) so far.

import type { Application } from "@statewalker/core.kernel";
import { ID as ASSISTANT } from "@statewalker/fragment.assistant/api";
import { ID as TALLY } from "@statewalker/fragment.tally/api";
import { ID as TODOS } from "@statewalker/fragment.todos/api";
import { ID as L10N } from "@statewalker/system.l10n/api";
import { ID as WORKBENCH } from "@statewalker/system.workbench/api";

export const assistantApp: Application = {
  id: "org.statewalker.app.assistant",
  version: "1.0.0",
  title: "Assistant",
  fragments: [L10N, WORKBENCH, TODOS, TALLY, ASSISTANT],
  branding: { title: "Assistant", accent: "#7c3aed" },
  settings: {},
};
