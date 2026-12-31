// The chat commands, for the views, the menus and the JSON API, each in one declaration (ADR
// fragment-declaration-api): their adapters reached through `ctx.get`, acting as the caller. None
// is exposed to agents. A command on one session fails `not-found` for one that is not the
// caller's.

import {
  type CommandScope,
  type Ctx,
  command,
  fail,
  Views,
  type Workspace,
} from "@statewalker/core.sdk";
import { asAgent, withinFiles } from "@statewalker/core.sdk/access/tokens";
import {
  answerOf,
  argsOf,
  FirstQuestions,
  RunTurn,
  type SessionEvent,
  StopTurn,
  stepsOf,
  Transcripts,
} from "@statewalker/fragment.assistant/api";
import { ID as AGENTS, Agents } from "@statewalker/system.agents/api";
import { CONTEXT_MENU } from "@statewalker/system.explorer/api";
import { ProjectFiles } from "@statewalker/system.files/api";
import { STARTBAR, Workbench } from "@statewalker/system.workbench/api";
import {
  AskAbout,
  type ChatSession,
  Chats,
  DeleteSession,
  DRAFT,
  FindFiles,
  FindSessions,
  ID,
  LastChat,
  ListSessions,
  NameFiles,
  NewSession,
  OpenSession,
  PageChat,
  pageChatView,
  RenameSession,
  RestOn,
  SESSION_TYPE,
  SESSIONS_TYPE,
  SendMessage,
  SessionHistory,
  ShowAnswer,
  ShowSessions,
  StartChat,
  StopSession,
  sessionsView,
  sessionView,
} from "./api.js";
import { entriesOf, matching, type NamedFile } from "./mentions.js";
import { heldOn } from "./rests.js";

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

/** The thread a session's turns run in. The one that took over the assistant's conversation goes on
 * in the member's own session there, so the agent remembers what was said. */
const inThread = ({ id, own }: ChatSession): { thread?: string } =>
  own ? {} : { thread: threadOf(id) };

/** Takes over, as one of `user`'s chats, what was said in their own session of the assistant (its
 * simple view, before there were chats, or its `Send`). Kept here before it is dropped there; one
 * at a time, so nothing is taken twice. */
export async function adopt(ctx: Ctx, user: string): Promise<void> {
  const { workspace } = ctx;
  const before = adopting.get(workspace) ?? Promise.resolve();
  const taken = before.then(async () => {
    const transcripts = ctx.get(Transcripts);
    const events = await transcripts.events(user);
    if (!events.length) return;
    const first = events.find((e) => e.role === "user")?.text ?? "";
    await ctx.get(Chats).adopt(user, events, titleOf(first), Date.now());
    await transcripts.drop(user, events);
  });
  adopting.set(
    workspace,
    taken.catch(() => {}),
  );
  await taken;
}
const adopting = new WeakMap<Workspace, Promise<void>>();

/** What `uri` names in the workspace, if it names something. */
const resourceAt = (workspace: Workspace, uri: unknown) => {
  try {
    return typeof uri === "string" ? workspace.resource(uri) : undefined;
  } catch {
    return undefined;
  }
};
/** The file `uri` names in the workspace, if it names one. */
const fileAt = (workspace: Workspace, uri: unknown) => {
  const file = resourceAt(workspace, uri);
  return file?.path ? file : undefined;
};

/** What the agent is told in a session of `user`'s about a page: which file that is. */
export const pageOf = async (
  workspace: Workspace,
  { user, caller }: { user: string; caller?: string },
  id: string,
) => {
  const session = await workspace.getFor(Chats, caller)?.find(user, id);
  const file = fileAt(workspace, session?.about);
  if (!file) return undefined;
  // as its file tools take it
  const path = JSON.stringify(`/${file.mount.name}/${file.path}`);
  return [
    `The user asks inside a page, the file ${path}: "this page" or "here" is that file.`,
    "Read it before you answer about it: it may have changed since you read it last.",
  ].join(" ");
};

/** The sessions whose running turn was stopped, until the view that sent it has read so: a
 * stopped turn ends as any other, with what was said so far. */
const stopped = new WeakMap<Workspace, Set<string>>();
const stopKey = (scope: CommandScope, id: string) => JSON.stringify([whose(scope), id]);
/** Whether session `id`'s turn was stopped, forgetting it. */
export const takeStopped = (scope: CommandScope, id: string): boolean =>
  stopped.get(scope.workspace)?.delete(stopKey(scope, id)) ?? false;

/** What a session's view shows: its events, then the turn that runs. */
export const shownSteps = (data: Record<string, unknown>) =>
  stepsOf([
    ...((data.events ?? []) as SessionEvent[]),
    ...((data.current ?? []) as SessionEvent[]),
  ]);

type OnOne =
  | typeof SendMessage
  | typeof StopSession
  | typeof SessionHistory
  | typeof RenameSession
  | typeof RestOn
  | typeof DeleteSession
  | typeof OpenSession;

/** The caller's session `id`: fails `not-found` for none of theirs. */
const theirs = async (ctx: Ctx, token: OnOne, id: string) =>
  (await ctx.get(Chats).find(whose(ctx), id)) ?? fail(token, "not-found", { id });

/** Opens a session's view, an empty one with the first questions, and brings it to the front, open
 * before or not, as a file's editor does (statewalker-platform#347). */
const openSession = async (ctx: Ctx, id: string) => {
  const user = whose(ctx);
  // asked here, as the caller: a view loads as the runtime, which sees every file
  // (none on a collection: they are asked of every document)
  const chats = ctx.get(Chats);
  const { questions } =
    (await chats.find(user, id))?.rests || (await chats.events(user, id)).length
      ? { questions: [] }
      : await ctx.runtime.run(FirstQuestions, {});
  const views = ctx.get(Views);
  const open = (await views.list()).includes(sessionView(user, id));
  const surfaceId = await views.open({
    id: sessionView(user, id),
    type: SESSION_TYPE,
    params: { user, session: id, questions },
  });
  // open already: it takes the new questions. Not awaited: a view reloads after the action it runs,
  // and `send` runs for a whole turn
  if (open && questions.length) void views.reload(surfaceId);
  if (ctx.workspace.registry.has(Workbench.id)) ctx.get(Workbench).focus(surfaceId);
  return { surfaceId };
};

/** Opens the caller's conversation about the file `uri`. */
const openAbout = async (ctx: Ctx, uri: string) => {
  const user = whose(ctx);
  const surfaceId = await ctx.get(Views).open({
    id: pageChatView(user, uri),
    type: SESSION_TYPE,
    params: { user, about: uri },
  });
  return { surfaceId };
};

export const commands = () => [
  command(
    NewSession,
    async (ctx, { title, collection, draft }) => {
      const user = whose(ctx);
      // before there is a session: one that can't rest on it is not made
      const on = collection && (await heldOn(ctx, NewSession, { collection, without: [] }));
      const chats = ctx.get(Chats);
      const session = await chats.create(user, (title ?? "").trim(), Date.now());
      if (collection && on)
        await chats.rest(user, session.id, { collection, title: on.title, without: [] });
      // as what they typed there and did not send: its view starts from it
      if (draft)
        await ctx
          .get(Views)
          .keepState?.(
            sessionView(user, session.id),
            { [DRAFT]: draft },
            ctx.caller ? { caller: ctx.caller } : {},
          );
      return { id: session.id, ...(await openSession(ctx, session.id)) };
    },
    { menu: { menu: "file", group: "new", order: 3, key: "Ctrl+Alt+C" } },
  ),
  command(RestOn, async (ctx, { id, collection, without = [] }) => {
    await theirs(ctx, RestOn, id);
    const chats = ctx.get(Chats);
    if (!collection) return chats.rest(whose(ctx), id, null);
    const { title } = await heldOn(ctx, RestOn, { collection, without });
    return chats.rest(whose(ctx), id, { collection, title, without });
  }),
  command(
    StartChat,
    async (ctx) => {
      const user = whose(ctx);
      await adopt(ctx, user);
      const chats = ctx.get(Chats);
      // one without a title: its first message gives it one
      for (const session of await chats.list(user))
        if (!session.title && !session.about && !session.rests) {
          const said = await chats.events(user, session.id);
          if (!said.length) return openSession(ctx, session.id);
        }
      return openSession(ctx, (await chats.create(user, "", Date.now())).id);
    },
    { menu: { menu: STARTBAR, icon: "square-pen" } },
  ),
  command(LastChat, async (ctx) => {
    const user = whose(ctx);
    await adopt(ctx, user);
    const chats = ctx.get(Chats);
    // one about a page is read in its page
    const last = (await chats.list(user)).find((s) => !s.about);
    return openSession(ctx, (last ?? (await chats.create(user, "", Date.now()))).id);
  }),
  command(ListSessions, async (ctx) => {
    await adopt(ctx, whose(ctx));
    return { sessions: await ctx.get(Chats).list(whose(ctx)) };
  }),
  command(FindSessions, async (ctx, { query }) => ({
    found: await ctx.get(Chats).search(whose(ctx), query),
  })),
  command(SendMessage, async (ctx, { id, text, stream }) => {
    const said = text.trim();
    const user = whose(ctx);
    // the caller's own session, whose history the harness keeps
    const session = await theirs(ctx, SendMessage, id);
    if (!said) return fail(SendMessage, "empty", {});
    const { within } = session.rests ? await heldOn(ctx, SendMessage, session.rests) : {};
    // the turn's progress goes to `stream` (the assistant's TurnStreams) while it runs
    const { events } = await ctx.runtime.run(RunTurn, {
      text: said,
      ...inThread(session),
      ...(within ? { within } : {}),
      ...(stream ? { stream } : {}),
    });
    await ctx.get(Chats).append(user, id, events, titleOf(said), Date.now());
    return { events };
  }),
  command(StopSession, async (ctx, { id }) => {
    const session = await theirs(ctx, StopSession, id);
    const marks = stopped.get(ctx.workspace) ?? new Set();
    stopped.set(ctx.workspace, marks);
    // marked first: the turn may end before the stop answers
    marks.add(stopKey(ctx, id));
    let done = false;
    try {
      done = (await ctx.runtime.run(StopTurn, inThread(session))).stopped;
    } finally {
      if (!done) takeStopped(ctx, id);
    }
    return { stopped: done };
  }),
  command(FindFiles, async (ctx, { query, id }) => {
    if (!ctx.caller) return { files: [] };
    const { rests } = (id && (await ctx.get(Chats).find(whose(ctx), id))) || {};
    // of a collection that can't be read, none: nothing can be sent either
    const { within } = rests
      ? await heldOn(ctx, SendMessage, rests).catch(() => ({ within: [] }))
      : {};
    // as the member's agent, whose tools read them: what is hidden from it is not offered
    const own = asAgent(ctx.caller, AGENTS);
    const agent = within ? withinFiles(own, within) : own;
    const found = await Promise.all(
      ctx.workspace.storages().map(async (project) => {
        const files = project.get(ProjectFiles);
        return files ? entriesOf(project.name, files.as(agent)).catch(() => []) : [];
      }),
    );
    return { files: matching(found.flat(), query) };
  }),
  command(NameFiles, async (ctx, { uris }) => {
    if (!ctx.caller) return { files: [] };
    const agent = asAgent(ctx.caller, AGENTS);
    const named = await Promise.all(
      uris.map(async (uri): Promise<NamedFile[]> => {
        const file = resourceAt(ctx.workspace, uri);
        const files = file?.mount.get(ProjectFiles)?.as(agent);
        if (!file || !files) return [];
        const path = `/${file.mount.name}${file.path ? `/${file.path}` : ""}`;
        if (!file.path) return [{ path, folder: true }];
        // hidden from the agent, or gone: it has no stats
        const stats = await files.stats(`/${file.path}`).catch(() => undefined);
        if (!stats) return [];
        return [stats.kind === "directory" ? { path, folder: true } : { path }];
      }),
    );
    return { files: named.flat() };
  }),
  command(SessionHistory, async (ctx, { id }) => {
    await theirs(ctx, SessionHistory, id);
    return { events: await ctx.get(Chats).events(whose(ctx), id) };
  }),
  command(RenameSession, async (ctx, { id, title }) => {
    await theirs(ctx, RenameSession, id);
    if (!title.trim()) return fail(RenameSession, "no-title", {});
    return ctx.get(Chats).rename(whose(ctx), id, title.trim(), Date.now());
  }),
  command(DeleteSession, async (ctx, { id }) => {
    const session = await theirs(ctx, DeleteSession, id);
    await ctx.get(Chats).remove(whose(ctx), id);
    // its harness session is forgotten (it stays in the harness, as the assistant's do)
    if (ctx.workspace.registry.has(Agents.id))
      await ctx.get(Agents).clear(whose(ctx), inThread(session).thread);
    ctx.get(Views).close(sessionView(whose(ctx), id));
    return { ok: true as const };
  }),
  command(OpenSession, async (ctx, { id }) => {
    await theirs(ctx, OpenSession, id);
    return openSession(ctx, id);
  }),
  // asks nothing and keeps nothing yet: a page may show it to whoever reads
  command(PageChat, async (ctx, { about }) => {
    const uri = fileAt(ctx.workspace, about)?.uri;
    return uri ? openAbout(ctx, uri) : fail(PageChat, "no-page", {});
  }),
  command(
    AskAbout,
    async (ctx, { uri }) => {
      const file = fileAt(ctx.workspace, uri)?.uri;
      return file ? openAbout(ctx, file) : fail(AskAbout, "not-a-file", {});
    },
    {
      menu: {
        menu: CONTEXT_MENU,
        title: "Ask About This File",
        group: "open",
        order: 90,
        when: ["file"],
        icon: "messages-square",
      },
    },
  ),
  // a command, not an action of the view: those wait for the turn that runs
  command(ShowAnswer, async (ctx, { view, call }) => {
    const views = ctx.get(Views);
    const open = await views.get(view);
    // a session's view is its member's alone
    if (open?.type !== SESSION_TYPE || open.params.user !== whose(ctx)) return { shown: false };
    const step = shownSteps(open.data).find((s) => s.call === call);
    const result = step && answerOf(step);
    const id = step?.event.tool?.command;
    if (!id || result === undefined) return { shown: false };
    const { caller } = ctx;
    const shown = await views.show?.(
      { command: id, args: argsOf(step.event), result, ...(caller ? { caller } : {}) },
      { slot: call, in: view },
    );
    return { shown: !!shown };
  }),
  command(
    ShowSessions,
    async (ctx) => ({
      surfaceId: await ctx.get(Views).open({
        id: sessionsView(whose(ctx)),
        type: SESSIONS_TYPE,
        params: { user: whose(ctx) },
      }),
    }),
    { menu: { menu: "view", group: "assistant", order: 1, icon: "messages-square" } },
  ),
];
