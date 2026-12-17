// The chat commands, for the views, the menus and the JSON API. None is exposed to agents.

import { type CommandScope, command, menu, Views, type Workspace } from "@statewalker/core.kernel";
import { RunTurn } from "@statewalker/fragment.assistant/api";
import { L10n } from "@statewalker/system.l10n/api";
import {
  DeleteSession,
  ID,
  ListSessions,
  NewSession,
  OpenSession,
  RenameSession,
  SESSION_TYPE,
  SESSIONS_TYPE,
  SESSIONS_VIEW,
  SendMessage,
  SessionHistory,
  ShowSessions,
  sessionView,
} from "./api.js";
import type { Link } from "./server.js";

export const textsOf = (workspace: Workspace) => workspace.require(L10n).translator(ID);

/** A title from the user's first message: its first line, at most 60 characters. */
export const titleOf = (text: string) => {
  const line = text.trim().split("\n")[0]?.trim() ?? "";
  return line.length > 60 ? `${line.slice(0, 59)}…` : line;
};

/** After a change: the Sessions view and the session's own view read again, if open. */
export async function refresh(workspace: Workspace, id?: string) {
  const views = workspace.require(Views);
  const open = await views.list();
  for (const view of [SESSIONS_VIEW, ...(id ? [sessionView(id)] : [])])
    if (open.includes(view))
      views.reload(view).catch(() => {
        // closed meanwhile
      });
}

const openSession = async (scope: CommandScope, id: string) => ({
  surfaceId: await scope.workspace
    .require(Views)
    .open({ id: sessionView(id), type: SESSION_TYPE, params: { session: id } }),
});

export const commands = (f: Link) => [
  command(
    NewSession,
    async (scope, { title }) => {
      const session = await f.server.create(String(title ?? "").trim(), Date.now());
      await refresh(scope.workspace);
      return { id: session.id, ...(await openSession(scope, session.id)) };
    },
    "New Chat",
  ),
  command(ListSessions, async () => ({ sessions: await f.server.list() }), "Chats"),
  command(
    SendMessage,
    async (scope, { id, text }) => {
      const t = await textsOf(scope.workspace);
      const said = String(text ?? "").trim();
      if (!said) throw new Error(t("error.empty", "Nothing to send"));
      const history = await f.server.events(String(id));
      const { events } = await scope.runtime.run(RunTurn, { history, text: said });
      await f.server.append(String(id), events, titleOf(said), Date.now());
      await refresh(scope.workspace, String(id));
      return { events };
    },
    "Send to the Chat",
  ),
  command(SessionHistory, async (_scope, { id }) => ({
    events: await f.server.events(String(id)),
  })),
  command(
    RenameSession,
    async (scope, { id, title }) => {
      const t = await textsOf(scope.workspace);
      const name = String(title ?? "").trim();
      if (!name) throw new Error(t("error.title", "A title cannot be empty"));
      const session = await f.server.rename(String(id), name, Date.now());
      await refresh(scope.workspace, session.id);
      return session;
    },
    "Rename Chat",
  ),
  command(
    DeleteSession,
    async (scope, { id }) => {
      await f.server.remove(String(id));
      scope.workspace.require(Views).close(sessionView(String(id)));
      await refresh(scope.workspace);
      return { ok: true as const };
    },
    "Delete Chat",
  ),
  command(OpenSession, async (scope, { id }) => {
    await f.server.get(String(id)); // refuses an unknown session
    return openSession(scope, String(id));
  }),
  command(
    ShowSessions,
    async (scope) => ({
      surfaceId: await scope.workspace
        .require(Views)
        .open({ id: SESSIONS_VIEW, type: SESSIONS_TYPE }),
    }),
    "Chats",
  ),
];

export const menus = () => [
  menu(ShowSessions, { menu: "view", title: "Chats", group: "5", icon: "messages-square" }),
  menu(NewSession, { menu: "file", title: "New Chat", group: "2", key: "Ctrl+Alt+C" }),
];
