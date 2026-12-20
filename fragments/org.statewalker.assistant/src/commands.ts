// The assistant's commands, for the Chat view, the menu and the JSON API; ask-user for agents too.

import { type CommandScope, command, menu, Views, type Workspace } from "@statewalker/core.kernel";
import { type AgentMember, Agents } from "@statewalker/system.agents/api";
import { Workbench } from "@statewalker/system.workbench/api";
import {
  AgentContext,
  type AgentContextApi,
  AnswerApproval,
  Approvals,
  AskUser,
  CHAT_TYPE,
  ClearSession,
  chatView,
  GetContext,
  History,
  RunTurn,
  Send,
  type SessionEvent,
  ShowChat,
  StopTurn,
} from "./api.js";
import type { Link } from "./server.js";
import { modeOf, progressOf, turn, turnHost } from "./session.js";

/** Whose session a command works on: its caller's. The runtime's own work (no caller: an
 * in-process call) has its own, "". */
export const whose = (scope: CommandScope): string =>
  scope.caller ? (scope.runtime.principal().user ?? "") : "";

/** The runtime's agents, when system.agents is installed and its host runs the harness
 * (statewalker/statewalker-root#940, #942): the member's turns then run on statewalker-ai's
 * harness, under the owner's model. Without it, or where the host runs no harness (plain Node),
 * the fake model and the model proxy answer, as before (both retire with
 * statewalker/statewalker-root#945). */
async function agentsOf(scope: CommandScope) {
  if (!scope.workspace.registry.has(Agents.id)) return undefined;
  const agents = scope.workspace.require(Agents);
  // the harness runs here and the owner chose its model; else the fake model or the model proxy
  // answers, until they retire (statewalker/statewalker-root#945)
  const { available, configured } = await agents.status();
  return available && configured ? agents : undefined;
}

/** The caller as a member the agents run for. */
function memberOf(scope: CommandScope): AgentMember {
  if (!scope.caller) throw new Error("An agent session is a member's: no caller");
  const { user, level } = scope.runtime.principal({ caller: scope.caller });
  return { user, level, caller: scope.caller };
}

/** After a change: `user`'s Chat view reads again, if open. */
async function refresh(workspace: Workspace, user: string) {
  const views = workspace.require(Views);
  const id = chatView(user);
  if ((await views.list()).includes(id)) void views.reload(id).catch(() => {});
}

export const commands = (f: Link) => [
  command(
    Send,
    async (scope, { text, stream }) => {
      const said = String(text ?? "").trim();
      if (!said) throw new Error("Nothing to send");
      // the turn's progress goes to `stream` while it runs; its events are kept when it ends
      const user = whose(scope);
      const agents = await agentsOf(scope);
      const events = agents
        ? await agents.send(memberOf(scope), said, progressOf(scope, stream), {
            ...turnHost(scope, said),
            mode: await modeOf(scope),
          })
        : (await turn(scope, await f.server.events(user), said, progressOf(scope, stream))).filter(
            (e) => e !== undefined,
          );
      await f.server.append(user, events);
      await refresh(scope.workspace, user);
      return { events };
    },
    "Send to the Assistant",
  ),
  command(
    Approvals,
    async (scope) => {
      const agents = await agentsOf(scope);
      if (!agents || !scope.caller) return { approvals: [] };
      return { approvals: await agents.approvals(memberOf(scope)) };
    },
    "Waiting Approvals",
  ),
  command(
    AnswerApproval,
    async (scope, { id, allow, stream }) => {
      const agents = await agentsOf(scope);
      if (!agents) throw new Error("No agent waits here");
      const user = whose(scope);
      const events = await agents.answer(
        memberOf(scope),
        String(id),
        allow === true,
        progressOf(scope, stream),
        { ...turnHost(scope, ""), mode: await modeOf(scope) },
      );
      await f.server.append(user, events);
      await refresh(scope.workspace, user);
      return { events };
    },
    "Answer an Approval",
  ),
  command(
    StopTurn,
    async (scope) => {
      const agents = await agentsOf(scope);
      if (!agents || !scope.caller) return { stopped: false };
      return { stopped: await agents.stop(memberOf(scope)) };
    },
    "Stop",
  ),
  command(
    AskUser,
    async (scope, { title, question, fields }) => {
      const names = Array.isArray(fields) && fields.length ? fields.map(String) : ["answer"];
      // in band when the caller answers that way (an MCP client's input request, #921)
      if (scope.ask) {
        const answer = await scope.ask({
          title: String(title),
          message: String(question),
          fields: names,
        });
        if (!answer.accepted) return { cancelled: true as const };
        return {
          answers: Object.fromEntries(names.map((n) => [n, String(answer.values[n] ?? "")])),
        };
      }
      const user = whose(scope);
      const answer = await scope.workspace.require(Workbench).ask({
        // asked in a member's turn: theirs alone to see and answer (#328)
        ...(user ? { answeredBy: user } : {}),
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
    async (scope, { history, text, stream, thread }) => {
      const said = String(text ?? "").trim();
      if (!said) throw new Error("Nothing to send");
      const earlier = (Array.isArray(history) ? history : []).filter(
        (e): e is SessionEvent =>
          !!e && ["user", "agent", "tool"].includes(e.role) && typeof e.text === "string",
      );
      // a thread of the caller's on the harness, where the agents run: it keeps the history. A
      // session with turns from before it had a thread stays on its own history (nothing is
      // migrated: statewalker/statewalker-root#943), so its agent keeps seeing them.
      const agents = thread ? await agentsOf(scope) : undefined;
      if (
        agents &&
        (earlier.length === 0 || (await agents.hasThread(whose(scope), String(thread))))
      ) {
        const events = await agents.send(
          memberOf(scope),
          said,
          progressOf(scope, stream),
          { ...turnHost(scope, said), mode: await modeOf(scope) },
          String(thread),
        );
        return { events };
      }
      return { events: await turn(scope, earlier, said, progressOf(scope, stream)) };
    },
    "Run a Turn",
  ),
  command(
    History,
    async (scope) => {
      // the member's harness session, where the agents run; the kept events otherwise
      const agents = await agentsOf(scope);
      if (agents && scope.caller) return { events: await agents.history(memberOf(scope)) };
      return { events: await f.server.events(whose(scope)) };
    },
    "Session",
  ),
  command(
    ClearSession,
    async (scope) => {
      const user = whose(scope);
      // the next message starts a new harness session; the old one stays there
      await (await agentsOf(scope))?.clear(user);
      const events = await f.server.clear(user);
      await refresh(scope.workspace, user);
      return { events };
    },
    "New Session",
  ),
  command(
    ShowChat,
    async (scope) => {
      const user = whose(scope);
      return {
        surfaceId: await scope.workspace
          .require(Views)
          .open({ id: chatView(user), type: CHAT_TYPE, params: { user } }),
      };
    },
    "Chat",
  ),
];

export const menus = () => [
  menu(ShowChat, { menu: "view", title: "Chat", group: "5", icon: "book-open" }),
  menu(ClearSession, { menu: "file", title: "New Session", group: "2" }),
];
