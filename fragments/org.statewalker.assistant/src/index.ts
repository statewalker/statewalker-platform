// The assistant fragment (statewalker/statewalker-root#847, A3): each member's agent session on
// statewalker-ai's harness, through system.agents (the owner's model; statewalker/statewalker-root#945
// retired the fake model and the model proxy), tools only the commands exposed to agents, calls
// under the user's policy (a setting per access level), approvals as the workbench's dialogs, and
// a Chat view. Where no agents run (plain Node, no model chosen) a turn says why. The policy is the
// runtime's AgentGate too: MCP clients' tool calls pass it (statewalker/statewalker-root#921). In
// the fragment declaration API (ADR fragment-declaration-api, statewalker/statewalker-root#1012):
// its transcripts reached only through its `Transcripts` adapter, its Chat view's tab its view
// type's (so no client half), reloaded by the change its server part announces.

import {
  AgentGate,
  adapter,
  defineFragment,
  provide,
  setting,
  settingsGroup,
  Views,
} from "@statewalker/core.kernel";
import { Agents } from "@statewalker/system.agents/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { ID, Transcripts, type TranscriptsApi, TurnStreams, turnStreams } from "./api.js";
import { commands } from "./commands.js";
import { type Settings, server } from "./server.js";
import { DEFAULTS, gate } from "./session.js";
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

export default defineFragment<typeof server, Settings>({
  id: ID,
  version: "1.0.0",
  title: "Assistant",
  settings: DEFAULTS,
  requires: [L10n, Views, Workbench, Agents],
  server,
  contributes: () => [
    // the Chat views' transcripts, as the caller
    adapter<TranscriptsApi, typeof server>(Transcripts, ({ server }) => ({
      events: (user) => server.events(user),
      append: (user, events) => server.append(user, events),
      clear: (user) => server.clear(user),
    })),
    // a running turn's progress, to the view action that streams it (#908)
    provide(TurnStreams, { level: "workspace", create: () => turnStreams() }),
    ...views(),
    ...commands(),
    settingsGroup({ id: GROUP, title: "Agent policy", order: 40 }),
    policy("read", "Reads"),
    policy("write", "Writes"),
    policy("admin", "Administration"),
    // every MCP tool call passes the user's policy (approvals asked in band, as input requests)
    provide(AgentGate, { level: "workspace", create: () => ({ pass: gate }) }),
  ],
});
