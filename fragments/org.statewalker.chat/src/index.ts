// The chat fragment (statewalker/statewalker-platform#313): sandclaw's chat-mini sessions on the
// platform. Many sessions kept in its instance, each turn run through the assistant (`RunTurn`:
// its tools, Allow/Ask/Block policy, approvals, plugins and model provider), a Sessions view and a
// view per session, drawn by its React client half (client/client.tsx) with shadcn/ui. In the
// fragment declaration API (ADR fragment-declaration-api, statewalker/statewalker-root#1012): the
// sessions reached only through its `Chats` adapter, and its views reloaded by the change its
// server part announces.

import { adapter, defineFragment, Views } from "@statewalker/core.kernel";
import { RunTurn } from "@statewalker/fragment.assistant/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Chats, type ChatsApi, ID } from "./api.js";
import { commands } from "./commands.js";
import { server } from "./server.js";
import { views } from "./views.js";

export default defineFragment<typeof server>({
  id: ID,
  version: "1.0.0",
  title: "Chat",
  requires: [L10n, Views, RunTurn],
  server,
  client: { source: "../client/client.tsx", components: ["ChatSession", "ChatSessions"] },
  contributes: () => [
    // each member's sessions, as the caller
    adapter<ChatsApi, typeof server>(Chats, ({ server }) => ({
      list: (user) => server.list(user),
      create: (user, title, now) => server.create(user, title, now),
      find: async (user, id) => (await server.find(user, id)) ?? undefined,
      rename: (user, id, title, now) => server.rename(user, id, title, now),
      remove: (user, id) => server.remove(user, id),
      events: (user, id) => server.events(user, id),
      append: (user, id, events, title, now) => server.append(user, id, events, title, now),
    })),
    ...views(),
    ...commands(),
  ],
});
