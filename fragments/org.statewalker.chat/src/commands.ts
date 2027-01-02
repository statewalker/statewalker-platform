// The chat commands, for the views, the menus and the JSON API, each in one declaration (ADR
// fragment-declaration-api): their adapters reached through `ctx.get`, acting as the caller. None
// is exposed to agents. A command on one session fails `not-found` for one that is not the
// caller's.

import {
  Access,
  type CommandToken,
  type Ctx,
  childUri,
  command,
  fail,
  Views,
  type Workspace,
} from "@statewalker/core.sdk";
import { asAgent, withinFiles } from "@statewalker/core.sdk/access/tokens";
import {
  answerOf,
  argsOf,
  DecideCalls,
  Drafts,
  FirstQuestions,
  Reads,
  RunTurn,
  type SessionEvent,
  StopTurn,
  stepsOf,
  Transcripts,
  UndoRun,
  WaitingCalls,
  waitingFiles,
} from "@statewalker/fragment.assistant/api";
import { ID as AGENTS, Agents } from "@statewalker/system.agents/api";
import { CONTEXT_MENU } from "@statewalker/system.explorer/api";
import { ProjectFiles, ReadFile, StatFile, WriteFile } from "@statewalker/system.files/api";
import { STARTBAR, Workbench } from "@statewalker/system.workbench/api";
import { confirmed, offerUndo } from "@statewalker/system.workbench/undo";
import {
  AskAbout,
  AskNew,
  type ChatSession,
  Chats,
  DeleteSession,
  DRAFT,
  FindFiles,
  FindSessions,
  ID,
  KeepAnswer,
  LastChat,
  LetGo,
  ListSessions,
  MAX_CHOSEN,
  NameFiles,
  NewSession,
  OpenSession,
  PageChat,
  PointAt,
  pageChatView,
  REVIEWS_TYPE,
  RenameSession,
  RestOn,
  RestoreSession,
  ReviewChanges,
  reviewsView,
  SESSION_TYPE,
  SESSIONS_TYPE,
  SendMessage,
  SessionHistory,
  SetMode,
  ShowAnswer,
  ShowReviews,
  ShowSessions,
  StartChat,
  StopSession,
  sessionsView,
  sessionView,
  UndoTurn,
  type WaitingElement,
} from "./api.js";
import { ANSWERS, filesNamed, pageName, pageOfAnswer, titleOf } from "./keep.js";
import { entriesOf, matching, type NamedFile } from "./mentions.js";
import { documentsOn, filesIn, heldOn } from "./rests.js";
import { markStopped, takeStopped, whose } from "./stopped.js";
import { turnIn } from "./turns.js";

export { titleOf, whose };

/** Whether nobody used a session yet: its first message gives it a title, and it is about nothing
 * chosen. `StartChat` opens such a one again, and the page's column leaves it out. */
export const isNew = ({ title, about, rests, own }: ChatSession) =>
  !title && !about && !rests && !own;

/** A session's thread on the agents' harness (statewalker/statewalker-root#943): each chat session
 * is a harness session of its member, which keeps its history. */
export const threadOf = (id: string) => `${ID}/${id}`;

/** The thread a session's turns run in. The one that took over the assistant's conversation goes on
 * in the member's own session there, so the agent remembers what was said. */
export const inThread = ({ id, own }: ChatSession): { thread?: string } =>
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

/** What a session's view shows: its events, then the turn that runs. */
export const shownSteps = (data: Record<string, unknown>) =>
  stepsOf([
    ...((data.events ?? []) as SessionEvent[]),
    ...((data.current ?? []) as SessionEvent[]),
  ]);

/** The summaries' command, by its id: an application may have none. */
const OVERVIEW = "org.statewalker.summaries/overview";

type OnOne =
  | typeof SendMessage
  | typeof StopSession
  | typeof SessionHistory
  | typeof KeepAnswer
  | typeof UndoTurn
  | typeof ReviewChanges
  | typeof RenameSession
  | typeof RestOn
  | typeof SetMode
  | typeof DeleteSession
  | typeof OpenSession;

/** The caller's session `id`: fails `not-found` for none of theirs. */
const theirs = async (ctx: Ctx, token: OnOne, id: string) =>
  (await ctx.get(Chats).find(whose(ctx), id)) ?? fail(token, "not-found", { id });

/** Whether something goes with a session that no Undo brings back: what its agent wanted to change
 * and waits for a decision, or what the assistant remembers of its own one. */
async function goesForGood(ctx: Ctx, session: ChatSession): Promise<boolean> {
  if (session.own) return true;
  const { thread = "" } = inThread(session);
  const [calls, files] = await Promise.all([
    ctx.get(WaitingCalls).calls(whose(ctx), thread),
    ctx.get(Drafts).entries(whose(ctx), thread),
  ]);
  return calls.length > 0 || waitingFiles(files).length > 0;
}

/** The first questions about a collection, by its file, last told to each member (an open view keeps
 * the parameters it was opened with). */
const told = new WeakMap<Workspace, Map<string, string[]>>();
export const questionsAbout = (workspace: Workspace, user: string, collection: string) =>
  told.get(workspace)?.get(JSON.stringify([user, collection]));

/** The first questions of an empty session, about what it rests on. Asked as the caller: a view loads
 * as the runtime, which sees every file. */
const firstOf = async (
  ctx: Ctx,
  id: string,
): Promise<{ questions: string[]; collection?: string }> => {
  const chats = ctx.get(Chats);
  const user = whose(ctx);
  if ((await chats.events(user, id)).length) return { questions: [] };
  const { rests } = (await chats.find(user, id)) ?? {};
  if (!rests) return ctx.runtime.run(FirstQuestions, {});
  const { collection } = rests;
  if (!ctx.workspace.registry.command(OVERVIEW)) return { questions: [], collection };
  const about = await ctx.runtime
    .run({ kind: "command", id: OVERVIEW } as CommandToken<object, { questions?: string[] }>, {
      uri: collection,
      limit: 1,
    })
    .catch(() => undefined);
  const questions = about?.questions ?? [];
  const all = told.get(ctx.workspace) ?? new Map<string, string[]>();
  told.set(ctx.workspace, all.set(JSON.stringify([user, collection]), questions));
  return { questions, collection };
};

/** Opens a session's view, an empty one with the first questions, and brings it to the front, open
 * before or not, as a file's editor does (statewalker-platform#347): on the page that asked, else on
 * every page of the member's. With `starting`, on the page that asked alone: a page that starts
 * opens its layout by no page's call, and leaves what the member reads in the others. */
const openSession = async (ctx: Ctx, id: string, starting = false) => {
  const user = whose(ctx);
  const first = await firstOf(ctx, id);
  const views = ctx.get(Views);
  const open = (await views.list()).includes(sessionView(user, id));
  const surfaceId = await views.open({
    id: sessionView(user, id),
    type: SESSION_TYPE,
    params: { user, session: id, ...first },
  });
  // open already: it takes the new questions. Not awaited: a view reloads after the action it runs,
  // and `send` runs for a whole turn
  if (open && first.questions.length) void views.reload(surfaceId);
  const { page } = ctx;
  if (ctx.workspace.registry.has(Workbench.id) && (page || !starting))
    ctx.get(Workbench).focus(surfaceId, user ? { user, ...(page ? { page } : {}) } : undefined);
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

/** Changes the elements that wait in the view `id`; one change after the other. */
const waiting = new WeakMap<Workspace, Promise<unknown>>();
const changeChosen = (
  ctx: Ctx,
  id: string,
  change: (now: WaitingElement[]) => WaitingElement[],
): Promise<WaitingElement[]> => {
  const before = waiting.get(ctx.workspace) ?? Promise.resolve();
  const done = before.then(async () => {
    const views = ctx.get(Views);
    const chosen = change(((await views.get(id))?.data.chosen ?? []) as WaitingElement[]);
    await views.update(id, { chosen });
    return chosen;
  });
  waiting.set(
    ctx.workspace,
    done.catch(() => {}),
  );
  return done;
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
  command(AskNew, async (ctx, { text, mode }) => {
    const user = whose(ctx);
    const chats = ctx.get(Chats);
    const { id } = await chats.create(user, titleOf(text.trim()), Date.now());
    if (mode) await chats.mode(user, id, mode);
    const { surfaceId } = await openSession(ctx, id);
    const views = ctx.workspace.require(Views);
    const data: Record<string, unknown> = {};
    const show = async () => {
      const { busy, ...rest } = data;
      // `busy` last, as the view's own fields; closed meanwhile, its next view has what was said
      if (await views.get(surfaceId)) await views.update(surfaceId, { ...rest, busy });
    };
    let begun = () => {};
    const runs = new Promise<void>((done) => {
      begun = done;
    });
    // not waited for: who asked reads it in the chat
    void turnIn(ctx, { id, text: text.trim(), ...(mode ? { mode } : {}) }, data, async () => {
      await show();
      begun();
    })
      .then(show)
      .catch((e) => console.error("the chat's view:", e))
      .finally(begun);
    await runs;
    return { id, surfaceId };
  }),
  command(RestOn, async (ctx, { id, collection, without = [] }) => {
    await theirs(ctx, RestOn, id);
    const chats = ctx.get(Chats);
    const user = whose(ctx);
    const on = collection && (await heldOn(ctx, RestOn, { collection, without }));
    const rests = collection && on ? { collection, title: on.title, without } : null;
    const session = await chats.rest(user, id, rests);
    // its first questions are of other documents now
    const views = ctx.get(Views);
    const view = sessionView(user, id);
    if ((await views.list()).includes(view)) {
      await firstOf(ctx, id);
      void views.reload(view);
    }
    return session;
  }),
  command(SetMode, async (ctx, { id, mode }) => {
    await theirs(ctx, SetMode, id);
    return ctx.get(Chats).mode(whose(ctx), id, mode);
  }),
  command(PointAt, async (ctx, { elements }) => {
    const user = whose(ctx);
    const chats = ctx.get(Chats);
    const open = new Set(await ctx.get(Views).list());
    // opened last, it was not always changed last
    const shown = (await chats.list(user)).find((s) => open.has(sessionView(user, s.id)));
    const { id } = shown ?? (await chats.create(user, "", Date.now()));
    const surfaceId = sessionView(user, id);
    if (!shown) await openSession(ctx, id);
    let full = false;
    await changeChosen(ctx, surfaceId, (now) => {
      full = now.length + elements.length > MAX_CHOSEN;
      return full ? now : [...now, ...elements.map((e) => ({ ...e, key: crypto.randomUUID() }))];
    });
    return full ? fail(PointAt, "too-many-elements", {}) : { id, surfaceId };
  }),
  // a command, not an action of the view: those wait for the turn that runs
  command(LetGo, async (ctx, { view, keys }) => {
    const open = await ctx.get(Views).get(view);
    if (open?.type !== SESSION_TYPE || open.params.user !== whose(ctx)) return { left: 0 };
    const left = await changeChosen(ctx, view, (now) => now.filter((e) => !keys.includes(e.key)));
    return { left: left.length };
  }),
  command(
    StartChat,
    async (ctx) => {
      const user = whose(ctx);
      await adopt(ctx, user);
      const chats = ctx.get(Chats);
      const unused = (await chats.list(user)).find(isNew);
      if (unused) return openSession(ctx, unused.id, true);
      return openSession(ctx, (await chats.create(user, "", Date.now())).id, true);
    },
    { menu: { menu: STARTBAR, icon: "square-pen" } },
  ),
  command(LastChat, async (ctx) => {
    const user = whose(ctx);
    await adopt(ctx, user);
    const chats = ctx.get(Chats);
    // one about a page is read in its page
    const last = (await chats.list(user)).find((s) => !s.about);
    return openSession(ctx, (last ?? (await chats.create(user, "", Date.now()))).id, true);
  }),
  command(ListSessions, async (ctx) => {
    await adopt(ctx, whose(ctx));
    return { sessions: await ctx.get(Chats).list(whose(ctx)) };
  }),
  command(FindSessions, async (ctx, { query }) => ({
    found: await ctx.get(Chats).search(whose(ctx), query),
  })),
  command(SendMessage, async (ctx, { id, text, stream, mode: asked }) => {
    const said = text.trim();
    const user = whose(ctx);
    // the caller's own session, whose history the harness keeps
    const session = await theirs(ctx, SendMessage, id);
    const mode = asked ?? session.mode;
    if (!said) return fail(SendMessage, "empty", {});
    const { within } = session.rests ? await heldOn(ctx, SendMessage, session.rests) : {};
    // its title from the start: a chat whose first answer is still being written, or failed, is no
    // new one for `StartChat`, and the list has it
    if (!session.title) await ctx.get(Chats).rename(user, id, titleOf(said), Date.now());
    // the turn's progress goes to `stream` (the assistant's TurnStreams) while it runs
    const { events } = await ctx.runtime.run(RunTurn, {
      text: said,
      ...inThread(session),
      ...(within ? { within } : {}),
      ...(mode === "plan" ? { plan: true } : {}),
      ...(stream ? { stream } : {}),
    });
    await ctx.get(Chats).append(user, id, events, titleOf(said), Date.now());
    return { events };
  }),
  command(StopSession, async (ctx, { id }) => {
    const session = await theirs(ctx, StopSession, id);
    // marked first: the turn may end before the stop answers
    markStopped(ctx, id);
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
  command(KeepAnswer, async (ctx, { id, event }) => {
    const { about, rests } = await theirs(ctx, KeepAnswer, id);
    const events = await ctx.get(Chats).events(whose(ctx), id);
    const page = pageOfAnswer(events, event);
    if (!page) return fail(KeepAnswer, "no-answer", {});
    const { workspace } = ctx;
    const near = fileAt(workspace, rests?.collection ?? about);
    const access = ctx.get(Access);
    const may = access.of({ caller: ctx.caller });
    const writes = (root: string) => ["write", "admin"].includes(may(childUri(root, ANSWERS)));
    const roots = [
      ...(near ? [workspace.projectOf(near.uri)?.root ?? near.mount.root] : []),
      ...workspace.storages().map((project) => project.root),
    ].filter(writes);
    if (!roots.length) return fail(KeepAnswer, "no-project", {});
    // who reads the page reads words of them
    const sources = [
      ...(await filesIn(ctx, filesNamed(events, event))),
      ...(about ? [about] : []),
      ...(rests ? await documentsOn(ctx, rests) : []),
    ];
    const root = roots.find((root) => {
      const at = childUri(root, `${ANSWERS}/${pageName(page.title)}`);
      return sources.every((uri) => access.covers?.(uri, at) ?? true);
    });
    if (!root) return fail(KeepAnswer, "not-for-all", {});
    for (let n = 1; ; n++) {
      const uri = childUri(root, `${ANSWERS}/${pageName(page.title, n)}`);
      if (!(await ctx.runtime.run(StatFile, { uri })).exists) {
        await ctx.runtime.run(WriteFile, { uri, text: page.text });
        return { uri };
      }
      const there = await ctx.runtime.run(ReadFile, { uri }).catch(() => undefined);
      if (there?.text === page.text) return { uri };
    }
  }),
  command(UndoTurn, async (ctx, { id, mark, over, leave }) => {
    await theirs(ctx, UndoTurn, id);
    const chats = ctx.get(Chats);
    const user = whose(ctx);
    const events = await chats.events(user, id);
    const changes = events.find((e) => e.changes?.mark === mark)?.changes;
    if (!changes) return fail(UndoTurn, "no-changes", {});
    const { since, undone } = await ctx.runtime.run(UndoRun, {
      by: changes.by,
      mark,
      ...(over ? { over } : {}),
      ...(leave ? { leave } : {}),
    });
    if (undone) await chats.turned(user, id, mark, undone);
    return since ? { since } : {};
  }),
  command(ReviewChanges, async (ctx, { id, ids, uris, accept, over, shown }) => {
    const session = await theirs(ctx, ReviewChanges, id);
    const { since, changes } = await ctx.runtime.run(DecideCalls, {
      ids,
      accept,
      ...(uris.length
        ? {
            files: {
              thread: inThread(session).thread ?? "",
              uris,
              ...(over ? { over } : {}),
              ...(shown === undefined ? {} : { shown }),
            },
          }
        : {}),
    });
    // a line of the conversation that says nothing: what was changed, and its Undo
    if (changes) {
      const at = Date.now();
      await ctx
        .get(Chats)
        .append(whose(ctx), id, [{ role: "tool", text: "", at, changes }], "", at);
    }
    return since ? { since } : {};
  }),
  command(RenameSession, async (ctx, { id, title }) => {
    await theirs(ctx, RenameSession, id);
    if (!title.trim()) return fail(RenameSession, "no-title", {});
    return ctx.get(Chats).rename(whose(ctx), id, title.trim(), Date.now());
  }),
  command(DeleteSession, async (ctx, { id, confirm = true }) => {
    const session = await theirs(ctx, DeleteSession, id);
    let forGood = await goesForGood(ctx, session);
    const title = session.title || (await ctx.t("session.untitled", "New chat"));
    const agreed = async () =>
      confirmed(ctx, {
        title: await ctx.t("session.delete.title", "Delete “{title}”?", { title }),
        ...(forGood
          ? {
              message: await ctx.t(
                "session.delete.message",
                "What its agent remembers, and the changes that wait there for your decision, go with it. They can't be brought back.",
              ),
            }
          : { undo: true }),
        yes: await ctx.t("session.delete.ok", "Delete Chat"),
      });
    if (confirm) {
      if (!(await agreed())) return { cancelled: true as const };
      // its agent may have gone on while the question stood: that it can't come back is asked anew
      if (!forGood && (await goesForGood(ctx, session))) {
        forGood = true;
        if (!(await agreed())) return { cancelled: true as const };
      }
    }
    await ctx.get(Chats).remove(whose(ctx), id, forGood);
    // its harness session waits for it, to go on with when it comes back; but the assistant's own,
    // which the next chat there would go on with, is forgotten (it stays in the harness)
    if (session.own && ctx.workspace.registry.has(Agents.id))
      await ctx.get(Agents).clear(whose(ctx), inThread(session).thread);
    // what its agent wanted to change goes with it
    await ctx.get(WaitingCalls).dropCalls(whose(ctx), inThread(session).thread ?? "");
    await ctx.get(Drafts).dropDraft(whose(ctx), inThread(session).thread ?? "");
    await ctx.get(Reads).dropReads(whose(ctx), inThread(session).thread ?? "", forGood);
    ctx.get(Views).close(sessionView(whose(ctx), id));
    if (forGood) return { ok: true as const };
    await offerUndo(
      ctx,
      await ctx.t("session.deleted", "Chat deleted: {title}", { title }),
      RestoreSession,
      { id },
    );
    return { ok: true as const };
  }),
  command(RestoreSession, async (ctx, { id }) => {
    const back = await ctx.get(Chats).restore(whose(ctx), id);
    if (!back) return fail(RestoreSession, "not-found", { id });
    await ctx.get(Reads).keepReads(whose(ctx), inThread(back).thread ?? "");
    return back;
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
    ShowReviews,
    async (ctx) => ({
      surfaceId: await ctx.get(Views).open({
        id: reviewsView(whose(ctx)),
        type: REVIEWS_TYPE,
        params: { user: whose(ctx) },
      }),
    }),
    { menu: { menu: "view", order: 4, icon: "shield-check" } },
  ),
  command(
    ShowSessions,
    async (ctx) => ({
      surfaceId: await ctx.get(Views).open({
        id: sessionsView(whose(ctx)),
        type: SESSIONS_TYPE,
        params: { user: whose(ctx) },
      }),
    }),
    { menu: { menu: "view", order: 1, icon: "messages-square" } },
  ),
];
