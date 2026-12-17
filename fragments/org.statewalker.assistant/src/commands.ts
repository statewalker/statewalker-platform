// The assistant's commands, for the Chat view, the menu and the JSON API; ask-user for agents too.

import { command, menu, Views, type Workspace } from "@statewalker/core.kernel";
import { Workbench } from "@statewalker/system.workbench/api";
import {
  AgentContext,
  type AgentContextApi,
  AskUser,
  CHAT_TYPE,
  CHAT_VIEW,
  ClearSession,
  GetContext,
  History,
  RunTurn,
  Send,
  type SessionEvent,
  ShowChat,
} from "./api.js";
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
      const [mine, ...rest] = await turn(scope, await f.server.events(), said);
      const events = [mine, ...rest].filter((e) => e !== undefined);
      await f.server.append(events);
      await refresh(scope.workspace);
      return { events };
    },
    "Send to the Assistant",
  ),
  command(
    AskUser,
    async (scope, { title, question, fields }) => {
      const names = Array.isArray(fields) && fields.length ? fields.map(String) : ["answer"];
      const answer = await scope.workspace.require(Workbench).ask({
        title: String(title),
        message: String(question),
        inputs: names.map((name) => ({ name, label: name === "answer" ? "Answer" : name })),
        choices: [
          { id: "ok", label: "Answer", variant: "primary" },
          { id: "cancel", label: "Cancel" },
        ],
      });
      if (answer.choice !== "ok") return { cancelled: true as const };
      return {
        answers: Object.fromEntries(names.map((n) => [n, String(answer.values[n] ?? "")])),
      };
    },
    "Ask the User",
  ),
  command(
    GetContext,
    async (scope) => {
      const { workspace } = scope;
      const open = new Set(await workspace.require(Views).list());
      const contexts = workspace.registry
        .match(workspace, AgentContext.id)
        .map((p) => p.create(workspace) as AgentContextApi)
        .filter((c) => open.has(c.view));
      return {
        views: await Promise.all(
          contexts.map(async (c) => ({
            view: c.view,
            description: c.description,
            content: await c.describe(),
          })),
        ),
      };
    },
    "What the Views Show",
  ),
  command(
    RunTurn,
    async (scope, { history, text }) => {
      const said = String(text ?? "").trim();
      if (!said) throw new Error("Nothing to send");
      const earlier = (Array.isArray(history) ? history : []).filter(
        (e): e is SessionEvent =>
          !!e && ["user", "agent", "tool"].includes(e.role) && typeof e.text === "string",
      );
      return { events: await turn(scope, earlier, said) };
    },
    "Run a Turn",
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
