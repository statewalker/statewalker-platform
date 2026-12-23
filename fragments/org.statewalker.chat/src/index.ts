// The chat fragment (statewalker/statewalker-platform#313): sandclaw's chat-mini sessions on the
// platform. Many sessions kept in its instance, each turn run through the assistant (`RunTurn`:
// its tools, Allow/Ask/Block policy, approvals, plugins and model provider), a Sessions view and a
// view per session, drawn by its React client half (client/client.tsx) with shadcn/ui. In the
// fragment declaration API (ADR fragment-declaration-api, statewalker/statewalker-root#1012): the
// sessions reached only through its `Chats` adapter, and its views reloaded by the change its
// server part announces. Its contributions are data (an array), read without running anything. It
// never imports the server part (src/server.ts, the `./server` entry): the host pairs the halves.

import { adapter, defineFragment, forward, Views } from "@statewalker/core.sdk";
import { RunTurn, StopTurn } from "@statewalker/fragment.assistant/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Chats, ID } from "./api.js";
import { commands } from "./commands.js";
import { views } from "./views.js";

export default defineFragment({
  id: ID,
  title: "Chat",
  requires: [L10n, Views, RunTurn, StopTurn],
  client: { source: "../client/client.tsx", components: ["ChatSession", "ChatSessions"] },
  contributes: [
    // each member's sessions, as the caller
    adapter(
      Chats,
      forward("list", "search", "create", "find", "rename", "remove", "events", "append"),
    ),
    ...views(),
    ...commands(),
  ],
});
