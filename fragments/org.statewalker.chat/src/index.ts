// The chat fragment (statewalker/statewalker-platform#313): sandclaw's chat-mini sessions on the
// platform. Many sessions kept in its instance, each turn run through the assistant (`RunTurn`:
// its tools, Allow/Ask/Block policy, approvals, plugins and model provider), a Sessions view and a
// view per session, drawn by its React client half (client/client.tsx) with shadcn/ui. In the
// fragment declaration API (ADR fragment-declaration-api, statewalker/statewalker-root#1012): the
// sessions reached only through its `Chats` adapter, and its views reloaded by the change its
// server part announces. Its contributions are data (an array), read without running anything. It
// never imports the server part (src/server.ts, the `./server` entry): the host pairs the halves.

import {
  adapter,
  defineFragment,
  filling,
  forward,
  provide,
  setting,
  settingsGroup,
  Views,
  type Workspace,
} from "@statewalker/core.sdk";
import { AgentPlugin, RunTurn, StopTurn } from "@statewalker/fragment.assistant/api";
import { BELOW_FILE } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Findable, HelpSource } from "@statewalker/system.workbench/api";
import { Chats, FindSessions, ID, ListSessions, OpenSession, PageChat } from "./api.js";
import { commands, pageOf, threadOf } from "./commands.js";
import { chatHelp } from "./help.js";
import { toldOf } from "./rests.js";
import { views } from "./views.js";

/** The setting: a chat about the file, under its editor. */
const UNDER_PAGES = "under-pages";

/** What a command takes, by name (" { uri, section? }"), but `own`, which only a page fills. */
const argsOf = (input: unknown, own?: string): string => {
  const { properties = {}, required = [] } = (input ?? {}) as {
    properties?: object;
    required?: readonly string[];
  };
  const names = Object.keys(properties)
    .filter((name) => name !== own)
    .map((name) => (required.includes(name) ? name : `${name}?`));
  return names.length ? ` { ${names.join(", ")} }` : "";
};

/** What the agent is told of `view` blocks, with the commands that run as they are drawn. */
const viewsToShow = (workspace: Workspace): string => {
  const { registry } = workspace;
  const shown = registry.commands().filter(({ id }) => {
    const { embed, access } = registry.command(id) ?? {};
    // a chat in a chat helps nobody
    return embed && access === "read" && id !== PageChat.id;
  });
  return [
    "Your answers are shown as Markdown. To show the user a live result among your words (a list",
    "of what was found, a file), write a code block of the language `view` that names a command",
    "and its arguments, for example:",
    "",
    "```view",
    "command: system.files/show-file",
    "args: { uri: resource://<project>/<path> }",
    "```",
    "",
    "It runs as the user who reads it, so do not copy its result into your answer. Show only what",
    "helps to answer. Commands that can be shown:",
    ...shown.map(({ id, title }) => {
      const { embed, embedIn, description, input } = registry.command(id) ?? {};
      return [
        `- ${id}${argsOf(input, embedIn)}: ${description ?? title}`,
        ...(embed === "once-asked" ? ["(once the user chooses Show)"] : []),
      ].join(" ");
    }),
  ].join("\n");
};

export default defineFragment({
  id: ID,
  title: "Chat",
  settings: { [UNDER_PAGES]: false },
  requires: [L10n, Views, RunTurn, StopTurn],
  client: {
    source: "../client/client.tsx",
    components: ["ChatSession", "ChatSessions", "ChatReviews"],
  },
  contributes: [
    // each member's sessions, as the caller
    adapter(
      Chats,
      forward(
        "list",
        "search",
        "create",
        "find",
        "rename",
        "rest",
        "mode",
        "remove",
        "restore",
        "events",
        "append",
        "adopt",
        "turned",
      ),
    ),
    // how the agent shows a view among its words: in this fragment's sessions, which draw them
    provide(AgentPlugin, {
      level: "workspace",
      create: (workspace) => ({
        name: "views",
        instructions: ({ thread }) =>
          thread?.startsWith(threadOf("")) ? viewsToShow(workspace) : undefined,
      }),
    }),
    // which page a conversation is in
    provide(AgentPlugin, {
      level: "workspace",
      create: (workspace) => ({
        name: "page",
        instructions: ({ thread, ...by }) =>
          thread?.startsWith(threadOf(""))
            ? pageOf(workspace, by, thread.slice(threadOf("").length))
            : undefined,
      }),
    }),
    // which documents a conversation rests on
    provide(AgentPlugin, {
      level: "workspace",
      create: (workspace) => ({
        name: "documents",
        instructions: ({ thread, ...by }) =>
          thread?.startsWith(threadOf(""))
            ? toldOf(workspace, by, thread.slice(threadOf("").length))
            : undefined,
      }),
    }),
    // under every file its editor shows, when the setting says so
    filling(PageChat, {
      slot: BELOW_FILE,
      order: 10,
      args: async ({ params }, ctx) =>
        (await ctx.setting<boolean>(UNDER_PAGES)) ? { about: String(params.uri) } : undefined,
    }),
    settingsGroup({ id: "chat", title: "Chat", icon: "messages-square", order: 21 }),
    setting({
      key: UNDER_PAGES,
      group: "chat",
      title: "Ask about a page under it",
      description: "Shows a chat about the file under its editor: each reader's own",
      type: "boolean",
    }),
    ...views(),
    ...commands(),
    // found by the search and by Ctrl+P
    provide(Findable, {
      level: "workspace",
      create: () => ({
        id: `${ID}/chats`,
        find: async ({ run, texts }, query, limit) => {
          const { found } = await run(FindSessions, { query });
          if (!found.length) return [];
          const { sessions } = await run(ListSessions, {});
          const titles = new Map(sessions.map((s) => [s.id, s.title]));
          const t = await texts(ID);
          return found.slice(0, limit).map(({ id, passage }) => ({
            title: titles.get(id) || t("session.untitled", "New chat"),
            kind: t("found.kind", "Chat"),
            icon: "messages-square",
            ...(passage && { detail: passage }),
            command: OpenSession.id,
            args: { id },
          }));
        },
      }),
    }),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => chatHelp }) }),
  ],
});
