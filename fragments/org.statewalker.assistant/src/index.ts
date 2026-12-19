// The assistant fragment (statewalker/statewalker-root#847, A3): an agent session on a fake model in
// its instance, tools only the commands exposed to agents, calls under the user's policy (a
// setting per access level), approvals as the workbench's dialogs, and a Chat view.

import { defineFragment, provide, setting, settingsGroup, Views } from "@statewalker/core.kernel";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { ID, TurnStreams, turnStreams } from "./api.js";
import { commands, menus } from "./commands.js";
import { server } from "./server.js";
import { DEFAULTS } from "./session.js";
import { views } from "./views.js";

const GROUP = `${ID}/policy`;
const choices = [
  { value: "allow", label: "Allow" },
  { value: "ask", label: "Ask" },
  { value: "block", label: "Block" },
];
const policy = (level: "read" | "write" | "admin", title: string) =>
  setting<typeof DEFAULTS>({
    key: `policy-${level}`,
    group: GROUP,
    title,
    description: `What an agent's call of a ${level} command does`,
    type: "choice",
    choices,
  });

export default defineFragment({
  id: ID,
  version: "1.0.0",
  // its view's tab in the platform's page (src/client.ts, statewalker-platform#342)
  client: { source: "client.ts", components: [] },
  title: "Assistant",
  settings: DEFAULTS,
  requires: [L10n, Views, Workbench],
  server,
  contributes: (f) => [
    // a running turn's progress, to the view action that streams it (#908)
    provide(TurnStreams, { level: "workspace", create: () => turnStreams() }),
    ...views(f),
    ...commands(f),
    ...menus(),
    settingsGroup({ id: GROUP, title: "Agent policy", order: 40 }),
    policy("read", "Reads"),
    policy("write", "Writes"),
    policy("admin", "Administration"),
  ],
});
