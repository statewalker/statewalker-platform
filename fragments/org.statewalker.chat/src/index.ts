// The chat fragment (statewalker/statewalker-platform#313): sandclaw's chat-mini sessions on the
// platform. Many sessions kept in its instance, each turn run through the assistant (`RunTurn`:
// its tools, Allow/Ask/Block policy, approvals, plugins and model provider), a Sessions view and a
// view per session, drawn by its React client half (client/client.tsx) with shadcn/ui.

import { defineFragment, Views } from "@statewalker/core.kernel";
import { RunTurn } from "@statewalker/fragment.assistant/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID } from "./api.js";
import { commands, menus } from "./commands.js";
import { server } from "./server.js";
import { views } from "./views.js";

export default defineFragment({
  id: ID,
  version: "1.0.0",
  title: "Chat",
  requires: [L10n, Views, RunTurn],
  server,
  client: { source: "../client/client.tsx", components: ["ChatSession", "ChatSessions"] },
  contributes: (f) => [...views(f), ...commands(f), ...menus()],
});
