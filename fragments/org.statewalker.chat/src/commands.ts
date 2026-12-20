// The chat commands, for the views, the menus and the JSON API. None is exposed to agents.

import { type CommandScope, command, menu, Views, type Workspace } from "@statewalker/core.kernel";
import { RunTurn } from "@statewalker/fragment.assistant/api";
import { Agents } from "@statewalker/system.agents/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import {
  DeleteSession,
  ID,
  ListSessions,
  NewSession,
  OpenSession,
  RenameSession,
  SESSION_TYPE,
  SESSIONS_TYPE,
  SendMessage,
  SessionHistory,
  ShowSessions,
  sessionsView,
  sessionView,
} from "./api.js";
import type { Link } from "./server.js";

export const textsOf = (workspace: Workspace) => workspace.require(L10n).translator(ID);

/** A title from the user's first message: its first line, at most 60 characters. */
export const titleOf = (text: string) => {
  const line = text.trim().split("\n")[0]?.trim() ?? "";
  return line.length > 60 ? `${line.slice(0, 59)}…` : line;
};

/** Whose sessions a command works on: its caller's. The runtime's own work (no caller: an
 * in-process call) has its own, "". */
export const whose = (scope: CommandScope): string =>
  scope.caller ? (scope.runtime.principal().user ?? "") : "";

/** A session's thread on the agents' harness (statewalker/statewalker-root#943): each chat session
 * is a harness session of its member, which keeps its history. */
export const threadOf = (id: string) => `${ID}/${id}`;

/** After a change: the member's Sessions view and the session's own view read again, if open. */
export async function refresh(workspace: Workspace, user: string, id?: string) {
  const views = workspace.require(Views);
  const open = await views.list();
  for (const view of [sessionsView(user), ...(id ? [sessionView(user, id)] : [])])
    if (open.includes(view))
      views.reload(view).catch(() => {
        // closed meanwhile
      });
}

/** Opens a session's view and brings it to the front, open before or not, as a file's editor
 * does (statewalker-platform#347). */
const openSession = async (scope: CommandScope, id: string) => {
  const user = whose(scope);
  const surfaceId = await scope.workspace
    .require(Views)
    .open({ id: sessionView(user, id), type: SESSION_TYPE, params: { user, session: id } });
  scope.workspace.get(Workbench)?.focus(surfaceId);
  return { surfaceId };
};

export const commands = (f: Link) => [
  command(
    NewSession,
    async (scope, { title }) => {
      const session = await f.server.create(whose(scope), String(title ?? "").trim(), Date.now());
      await refresh(scope.workspace, whose(scope));
      return { id: session.id, ...(await openSession(scope, session.id)) };
    },
    "New Chat",
  ),
  command(
    ListSessions,
    async (scope) => ({ sessions: await f.server.list(whose(scope)) }),
    "Chats",
  ),
  command(
    SendMessage,
    async (scope, { id, text, stream }) => {
      const t = await textsOf(scope.workspace);
      const said = String(text ?? "").trim();
      if (!said) throw new Error(t("error.empty", "Nothing to send"));
      const user = whose(scope);
      // the caller's own session (throws for one that is not), whose history the harness keeps
      await f.server.events(user, String(id));
      // the turn's progress goes to `stream` (the assistant's TurnStreams) while it runs
      const { events } = await scope.runtime.run(RunTurn, {
        text: said,
        thread: threadOf(String(id)),
        ...(stream ? { stream: String(stream) } : {}),
      });
      await f.server.append(user, String(id), events, titleOf(said), Date.now());
      await refresh(scope.workspace, user, String(id));
      return { events };
    },
    "Send to the Chat",
  ),
  command(SessionHistory, async (scope, { id }) => ({
    events: await f.server.events(whose(scope), String(id)),
  })),
  command(
    RenameSession,
    async (scope, { id, title }) => {
      const t = await textsOf(scope.workspace);
      const name = String(title ?? "").trim();
      if (!name) throw new Error(t("error.title", "A title cannot be empty"));
      const session = await f.server.rename(whose(scope), String(id), name, Date.now());
      await refresh(scope.workspace, whose(scope), session.id);
      return session;
    },
    "Rename Chat",
  ),
  command(
    DeleteSession,
    async (scope, { id }) => {
      await f.server.remove(whose(scope), String(id));
      // its harness session is forgotten (it stays in the harness, as the assistant's do)
      if (scope.workspace.registry.has(Agents.id))
        await scope.workspace.require(Agents).clear(whose(scope), threadOf(String(id)));
      scope.workspace.require(Views).close(sessionView(whose(scope), String(id)));
      await refresh(scope.workspace, whose(scope));
      return { ok: true as const };
    },
    "Delete Chat",
  ),
  command(OpenSession, async (scope, { id }) => {
    await f.server.get(whose(scope), String(id)); // refuses an unknown session, or another's
    return openSession(scope, String(id));
  }),
  command(
    ShowSessions,
    async (scope) => ({
      surfaceId: await scope.workspace.require(Views).open({
        id: sessionsView(whose(scope)),
        type: SESSIONS_TYPE,
        params: { user: whose(scope) },
      }),
    }),
    "Chats",
  ),
];

export const menus = () => [
  menu(ShowSessions, { menu: "view", title: "Chats", group: "5", icon: "messages-square" }),
  menu(NewSession, { menu: "file", title: "New Chat", group: "2", key: "Ctrl+Alt+C" }),
];
