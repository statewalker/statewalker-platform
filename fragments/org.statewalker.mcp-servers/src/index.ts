// The MCP servers fragment's runtime half: the gateway to its server part, its commands and its
// view, and the outside tools, which are commands of the workspace while it runs (tools.ts). It
// never imports ./server.js: the host pairs the two halves.

import { adapter, defineFragment, forward, provide, Vault, Views } from "@statewalker/core.sdk";
import { AgentCommands } from "@statewalker/fragment.assistant/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { ID } from "./api.js";
import { commands } from "./commands.js";
import { Servers } from "./servers.js";
import { addTools, outsideOf, waysOf } from "./tools.js";
import { views } from "./views.js";

export default defineFragment({
  id: ID,
  title: "MCP servers",
  requires: [L10n, Views, Workbench, Vault],
  start: (ctx) => {
    addTools(ctx);
    return undefined;
  },
  contributes: [
    adapter(
      Servers,
      forward(
        "list",
        "look",
        "add",
        "refresh",
        "remove",
        "restore",
        "connect",
        "disconnect",
        "reconnect",
        "call",
      ),
    ),
    // an agent is told its tools once the outside ones are there
    provide(AgentCommands, {
      level: "workspace",
      create: (workspace) => ({
        ready: async () => outsideOf(workspace)?.ready(),
        connections: async (user, caller) =>
          (await workspace.requireFor(Servers, caller).list())
            .filter((server) => server.user === undefined || server.user === user)
            .flatMap(waysOf),
        choiceOf: (id) => outsideOf(workspace)?.choiceOf(id),
      }),
    }),
    ...commands(),
    ...views(),
  ],
});
