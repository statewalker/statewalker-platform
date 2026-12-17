// The assistant's commands, for the Chat view, the menu and the JSON API (no agent exposure).

import { command, menu, Views, type Workspace } from "@statewalker/core.kernel";
import { CHAT_TYPE, CHAT_VIEW, ClearSession, History, Send, ShowChat } from "./api.js";
import type { Link } from "./server.js";
import { turn } from "./session.js";

async function refresh(workspace: Workspace) {
  const views = workspace.require(Views);
  if ((await views.list()).includes(CHAT_VIEW)) void views.reload(CHAT_VIEW).catch(() => {});
}

export const commands = (f: Link) => [
  command(
    Send,
    async (scope, { text }) => {
      const said = String(text ?? "").trim();
      if (!said) throw new Error("Nothing to send");
      // the user's words show at once, the answer when the turn ends (it may wait for an approval)
      const [mine, ...rest] = await turn(f, scope, said);
      const events = [mine, ...rest].filter((e) => e !== undefined);
      await f.server.append(events);
      await refresh(scope.workspace);
      return { events };
    },
    "Send to the Assistant",
  ),
  command(History, async () => ({ events: await f.server.events() }), "Session"),
  command(
    ClearSession,
    async (scope) => {
      const events = await f.server.clear();
      await refresh(scope.workspace);
      return { events };
    },
    "New Session",
  ),
  command(
    ShowChat,
    async (scope) => ({
      surfaceId: await scope.workspace.require(Views).open({ id: CHAT_VIEW, type: CHAT_TYPE }),
    }),
    "Chat",
  ),
];

export const menus = () => [
  menu(ShowChat, { menu: "view", title: "Chat", group: "5", icon: "book-open" }),
  menu(ClearSession, { menu: "file", title: "New Session", group: "2" }),
];
