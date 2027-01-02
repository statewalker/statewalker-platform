// The assistant fragment (statewalker/statewalker-root#847, A3): each member's agent session on
// statewalker-ai's harness, through system.agents (the owner's model; statewalker/statewalker-root#945
// retired the fake model and the model proxy), tools only the commands exposed to agents, calls
// under the user's policy (a setting per access level, and per command), approvals as the workbench's dialogs, and
// a Chat view. Where no agents run (plain Node, no model chosen) a turn says why. The policy is the
// runtime's AgentGate too: MCP clients' tool calls pass it (statewalker/statewalker-root#921). In
// the fragment declaration API (ADR fragment-declaration-api, statewalker/statewalker-root#1012):
// its transcripts reached only through its `Transcripts` adapter, its Chat view's tab its view
// type's (so no client half), reloaded by the change its server part announces. Its contributions
// are data (an array), read without running anything. It never imports the server part
// (src/server.ts, the `./server` entry): the host pairs the halves.

import {
  AgentGate,
  adapter,
  defineFragment,
  forward,
  provide,
  setting,
  settingsGroup,
  Views,
} from "@statewalker/core.sdk";
import { Search } from "@statewalker/fragment.search/api";
import { GUIDE, GUIDE_TOOLS } from "@statewalker/fragment.search/guide";
import { Agents } from "@statewalker/system.agents/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource, MoreSettings, Workbench } from "@statewalker/system.workbench/api";
import {
  AgentPlugin,
  AllowedCalls,
  Connections,
  Drafts,
  Grants,
  ID,
  Reads,
  Restricted,
  Suggested,
  suggested,
  Transcripts,
  TurnStreams,
  turnStreams,
  WaitingCalls,
} from "./api.js";
import { commands } from "./commands.js";
import { assistantHelp } from "./help.js";
import { connectionsOf } from "./outside.js";
import { choicesOf, commandPolicies, GROUP, LEVELS } from "./policy.js";
import { RESTRICTED } from "./restricted.js";
import { draftVersions, reviewCommands } from "./review.js";
import { allowedCalls, gate, instructions, type Settings, toolList } from "./session.js";
import { OUTSIDE_TOOLS, TOOLS } from "./tools.js";

const policy = (level: keyof typeof LEVELS) =>
  setting<Settings>({
    key: `policy-${level}`,
    group: GROUP,
    title: LEVELS[level],
    description: `What an agent's call of ${level === "admin" ? "an" : "a"} ${level} command does`,
    type: "choice",
    choices: choicesOf(level),
  });

export default defineFragment({
  id: ID,
  title: "Assistant",
  // the policy's defaults (the gate falls back to the same, src/session.ts)
  settings: {
    "policy-read": "allow",
    "policy-write": "ask",
    "policy-admin": "block",
    [TOOLS]: "find",
    [RESTRICTED]: "",
    [OUTSIDE_TOOLS]: "find",
  },
  requires: [L10n, Views, Workbench, Agents],
  contributes: [
    // the Chat views' transcripts, as the caller
    adapter(Transcripts, forward("events", "append", "clear", "drop")),
    // the calls that wait for their member's review, as the caller
    adapter(WaitingCalls, forward("keep", "calls", "take", "settle", "forget", "dropCalls")),
    // … and the files that the agent changed in its drafts
    adapter(
      Drafts,
      forward("lately", "entries", "content", "put", "undraft", "decide", "told", "dropDraft"),
    ),
    // … and the connections to outside services that each conversation was given
    adapter(Grants, forward("given", "give")),
    // … and what its agent read there
    adapter(Reads, forward("noteReads", "settleReads", "reads", "dropReads", "keepReads")),
    // … and whether it was restricted
    adapter(Restricted, forward("restrictedBy", "restrict")),
    provide(Connections, { level: "workspace", create: connectionsOf }),
    // a draft's side of a comparison
    draftVersions,
    // a running turn's progress, to the view action that streams it (#908)
    provide(TurnStreams, { level: "workspace", create: () => turnStreams() }),
    // what each member was last suggested, to their views
    provide(Suggested, { level: "workspace", create: () => suggested() }),
    ...commands(),
    ...reviewCommands(),
    // how to find something in the files, where there is a search: here, as the search fragment can't
    // name this one's tokens
    provide(AgentPlugin, {
      level: "workspace",
      create: ({ registry }) => {
        const there = registry.has(Search.id);
        return {
          name: "search",
          instructions: there ? GUIDE : "",
          tools: there ? [...GUIDE_TOOLS] : [],
        };
      },
    }),
    settingsGroup({
      id: GROUP,
      title: "Agent policy",
      icon: "shield-check",
      description:
        "What agents may run. A choice for one command wins over its level. A choice for everyone here can only be stricter than the owner's own.",
      order: 40,
    }),
    policy("read"),
    policy("write"),
    policy("admin"),
    setting<Settings>({
      key: TOOLS,
      group: GROUP,
      title: "Commands given to the assistant",
      description:
        "It finds the commands it needs for each request, or gets all of them every time, which makes each request larger. With few commands it always gets all.",
      type: "choice",
      choices: [
        { value: "find", label: "Those it finds" },
        { value: "all", label: "All of them" },
      ],
      order: 1,
    }),
    setting<Settings>({
      key: OUTSIDE_TOOLS,
      group: GROUP,
      title: "Commands given to outside agents",
      description:
        "An agent of another program (over MCP) gets a few commands and finds the others, or gets all of them in a long list. One that adds ?tools=all or ?tools=find to the address chooses itself.",
      type: "choice",
      choices: [
        { value: "find", label: "Those it finds" },
        { value: "all", label: "All of them" },
      ],
      order: 2,
    }),
    setting<Settings>({
      key: RESTRICTED,
      group: GROUP,
      title: "Restricted folders",
      description:
        "Folders whose files must not get out, with commas between them: notes/salaries, notes/contracts. Once the assistant has read from one, everything it would send outside in that conversation asks you first, whatever the choices here say.",
      type: "string",
      order: 3,
    }),
    // … and one per command, once the runtime knows them
    provide(MoreSettings, { level: "workspace", create: commandPolicies }),
    // every MCP tool call passes the user's policy (approvals asked in band, as input requests), and
    // an MCP client is told how things work here
    provide(AgentGate, {
      level: "workspace",
      create: () => ({ pass: gate, instructions, tools: toolList }),
    }),
    // the calls it let through, for the commands that run for an agent only then
    provide(AllowedCalls, { level: "workspace", create: allowedCalls }),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => assistantHelp }) }),
  ],
});
