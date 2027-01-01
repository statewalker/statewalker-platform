// The chat's two view types: a member's Sessions view and a session's view (its member in
// `params.user`, the session in `params.session`): a view reads as the member it was opened for,
// an action acts as its caller (whose own sessions the commands work on). Each is one component of the client half, which draws the
// object's whole data model; its actions run the chat's commands, and a failure shows as `status`.
// A turn streams into the session's view while it runs: `busy`, and `current`, the turn's events
// so far (the agent's text growing), written whole about every 100 ms; `events` is written once,
// when the turn ends (statewalker/statewalker-root#908). Both reload when the server part
// announces a change of the sessions (`on: [ChatsChanged]`). Their tabs' titles and icons are their
// view types' (the client half places the Sessions view in the aside column).

import { type Ctx, shownPath, viewType } from "@statewalker/core.sdk";
import type { ViewSlot } from "@statewalker/core.sdk/views";
import {
  Drafts,
  Suggested,
  streamKey,
  TranscriptChanged,
  TurnStreams,
  throttled,
  type WaitingCall,
  WaitingCalls,
  WaitingChanged,
  type WaitingFile,
  waitingFiles,
  waitingOf,
} from "@statewalker/fragment.assistant/api";
import { ListCollections } from "@statewalker/fragment.collections/api";
import { NewNote } from "@statewalker/fragment.notes/api";
import { GetAgentsStatus, MODEL_SETTINGS } from "@statewalker/system.agents/api";
import { ProjectFiles } from "@statewalker/system.files/api";
import { slotsIn } from "@statewalker/system.files/embedded-calls";
import { ShowSettings } from "@statewalker/system.workbench/api";
import {
  CHAT_REVIEWS,
  CHAT_SESSION,
  CHAT_SESSIONS,
  type ChatSession,
  Chats,
  ChatsChanged,
  DeleteSession,
  FindSessions,
  type Mode,
  NewSession,
  OpenSession,
  REVIEWS_TYPE,
  RenameSession,
  type ReviewedChange,
  type ReviewGroup,
  SESSION_TYPE,
  SESSIONS_TYPE,
  SendMessage,
  type Unsent,
} from "./api.js";
import {
  adopt,
  inThread,
  isNew,
  questionsAbout,
  shownSteps,
  takeStopped,
  whose,
} from "./commands.js";

const failure = (e: unknown) => String((e as Error)?.message ?? e);

/** Why nobody would answer a message here, said before one is sent: this host runs no agents, or
 * no model is chosen yet (`settings`: they say which). "" when an agent answers. */
async function silenceOf(
  ctx: Ctx,
  user: string,
): Promise<{ why: string; settings: boolean; set?: string }> {
  const { registry } = ctx.workspace;
  if (!registry.command(GetAgentsStatus.id)) return { why: "", settings: false };
  const { available, configured, needs } = await ctx.runtime.run(GetAgentsStatus, {});
  if (!available)
    return {
      why: await ctx.t("session.noAgents", "No agent answers here: this server does not run them."),
      settings: false,
    };
  if (configured) return { why: "", settings: false };
  // the model is the owner's: only an owner is offered the settings
  if (user && levelOf(ctx, user) !== "admin")
    return {
      why: await ctx.t("session.ownerSets", "No agent answers yet: the owner has to set it up."),
      settings: false,
    };
  const key = needs === "key";
  return {
    why: key
      ? await ctx.t("session.noKey", "No agent answers yet: the key of the model is missing.")
      : await ctx.t("session.noModel", "No agent answers yet: no model is chosen."),
    settings: !!registry.command(ShowSettings.id),
    ...(key ? { set: await ctx.t("session.setKey", "Set the key") } : {}),
  };
}

const levelOf = (ctx: Ctx, user: string) => {
  try {
    return ctx.runtime.member(user).level;
  } catch {
    return undefined;
  }
};

/** The messages of a session's view that got no answer, oldest first. */
const unsentOf = (data: Record<string, unknown>) => (data.unsent ?? []) as Unsent[];
/** Drops the one with this id, never another one in its place; whether it was there. */
const forget = (data: Record<string, unknown>, id: unknown): boolean => {
  const all = unsentOf(data);
  data.unsent = all.filter((m) => m.id !== id);
  return unsentOf(data).length < all.length;
};

/** The texts of a list of changes to review. */
const reviewLabels = async (ctx: Ctx) => ({
  review: await ctx.t("session.review", "Waiting for your review: {count}"),
  accept: await ctx.t("session.accept", "Accept"),
  discard: await ctx.t("session.discard", "Discard"),
  acceptAll: await ctx.t("session.acceptAll", "Accept all"),
  discardAll: await ctx.t("session.discardAll", "Discard all"),
  details: await ctx.t("session.details", "What it would do"),
  started: await ctx.t(
    "session.started",
    "It was started, and has not answered. Accepted again, it may run twice.",
  ),
  forReview: await ctx.t("session.forReview", "Sent for review"),
  fileNew: await ctx.t("session.fileNew", "new"),
  fileChanged: await ctx.t("session.fileChanged", "changed"),
  fileDeleted: await ctx.t("session.fileDeleted", "deleted"),
  showFile: await ctx.t("session.showFile", "Compare with the file as it is now"),
  reviewSince: await ctx.t(
    "session.reviewSince",
    "Changed by someone since the agent did. Accept anyway? What is there now would be replaced:",
  ),
  reviewOver: await ctx.t("session.reviewOver", "Accept these too"),
  reviewLeave: await ctx.t("session.reviewLeave", "Accept the others"),
  cut: await ctx.t("session.cut", "… and {count} more characters"),
});

/** The thread the assistant keeps a session's changes under. */
const threadIn = (session: ChatSession) => inThread(session).thread ?? "";

/** How many changes wait in each of a member's conversations, by its thread. */
async function waitingIn(ctx: Ctx, user: string) {
  const [kept, entries] = await Promise.all([
    ctx.get(WaitingCalls).calls(user),
    ctx.get(Drafts).entries(user),
  ]);
  const all = new Map<string, { calls: WaitingCall[]; files: WaitingFile[] }>();
  const of = (thread: string) => {
    const known = all.get(thread) ?? { calls: [], files: [] };
    all.set(thread, known);
    return known;
  };
  const titleOf = (id: string) => ctx.workspace.registry.command(id)?.title;
  // (`waitingOf` answers those that wait alone, in their order)
  for (const call of kept) of(call.thread).calls.push(...waitingOf([call], titleOf));
  for (const thread of new Set(entries.map((e) => e.thread)))
    of(thread).files = waitingFiles(entries.filter((e) => e.thread === thread));
  for (const [thread, { calls, files }] of all)
    if (!calls.length && !files.length) all.delete(thread);
  return all;
}

export const views = () => [
  viewType({
    type: SESSIONS_TYPE,
    title: "Chats",
    icon: "messages-square",
    // … and when something is said to the assistant itself, which becomes one of the chats
    on: [ChatsChanged, TranscriptChanged, WaitingChanged],
    data: ["sessions", "waiting", "found", "labels", "status"],
    async load(object, ctx) {
      const user = String((object.params as { user?: string })?.user ?? "");
      await adopt(ctx, user);
      const untitled = await ctx.t("session.untitled", "New chat");
      const waits = await waitingIn(ctx, user);
      const waiting = (thread: string) => {
        const { calls = [], files = [] } = waits.get(thread) ?? {};
        return calls.length + files.length;
      };
      object.data.sessions = (await ctx.get(Chats).list(user)).map((s) => ({
        ...s,
        title: s.title || untitled,
        ...(isNew(s) ? { fresh: true } : {}),
        // what waits for the member's review there
        waiting: waiting(threadIn(s)),
      }));
      object.data.waiting = [...waits.keys()].reduce((n, thread) => n + waiting(thread), 0);
      object.data.labels = {
        new: await ctx.t("sessions.new", "New chat"),
        empty: await ctx.t("sessions.empty", "No chats yet"),
        rename: await ctx.t("sessions.rename", "Rename"),
        delete: await ctx.t("sessions.delete", "Delete"),
        save: await ctx.t("sessions.save", "Save"),
        cancel: await ctx.t("sessions.cancel", "Cancel"),
        find: await ctx.t("sessions.find", "Find in chats"),
        none: await ctx.t("sessions.none", "No chat says that"),
        today: await ctx.t("sessions.today", "Today"),
        yesterday: await ctx.t("sessions.yesterday", "Yesterday"),
        week: await ctx.t("sessions.week", "Previous 7 days"),
        earlier: await ctx.t("sessions.earlier", "Earlier"),
        review: await ctx.t("sessions.review", "Changes to review: {count}"),
      };
      object.data.found ??= null;
      object.data.status ??= "";
    },
    components: () => [{ id: "root", component: CHAT_SESSIONS }],
    actions: {
      async new({ object, ctx }) {
        try {
          await ctx.runtime.run(NewSession, {});
          object.data.status = "";
        } catch (e) {
          object.data.status = failure(e);
        }
      },
      /** What the list is narrowed to: `found`, with the query it answers. */
      async find({ object, input, ctx }) {
        const query = String(input.query ?? "");
        try {
          const { found } = await ctx.runtime.run(FindSessions, { query });
          object.data.found = { query, sessions: found };
          object.data.status = "";
        } catch (e) {
          object.data.status = failure(e);
        }
      },
      async open({ object, input, ctx }) {
        try {
          await ctx.runtime.run(OpenSession, { id: String(input.id) });
        } catch (e) {
          object.data.status = failure(e);
        }
      },
      async rename({ object, input, ctx }) {
        try {
          await ctx.runtime.run(RenameSession, {
            id: String(input.id),
            title: String(input.title ?? ""),
          });
          object.data.status = "";
        } catch (e) {
          object.data.status = failure(e);
        }
      },
      async delete({ object, input, ctx }) {
        try {
          await ctx.runtime.run(DeleteSession, { id: String(input.id) });
          object.data.status = "";
        } catch (e) {
          object.data.status = failure(e);
        }
      },
    },
  }),
  viewType({
    type: REVIEWS_TYPE,
    title: "Changes to Review",
    icon: "shield-check",
    on: [ChatsChanged, WaitingChanged],
    data: ["groups", "lately", "labels"],
    async load(object, ctx) {
      const user = String((object.params as { user?: string })?.user ?? "");
      const untitled = await ctx.t("session.untitled", "New chat");
      const elsewhere = await ctx.t("reviews.elsewhere", "In no chat");
      const chats = new Map(
        (await ctx.get(Chats).list(user)).map((s) => [
          threadIn(s),
          { session: s.id, title: s.title || untitled },
        ]),
      );
      object.data.groups = [...(await waitingIn(ctx, user))].map(
        ([thread, waits]): ReviewGroup => ({
          ...(chats.get(thread) ?? { session: "", title: elsewhere }),
          thread,
          ...waits,
        }),
      );
      object.data.lately = (await ctx.get(Drafts).lately(user)).map(
        ({ thread, command, about, accepted, at }): ReviewedChange => ({
          session: chats.get(thread)?.session ?? "",
          chat: chats.get(thread)?.title ?? "",
          ...(command ? { title: ctx.workspace.registry.command(command)?.title ?? command } : {}),
          ...{ about, accepted, at },
        }),
      );
      object.data.labels = {
        ...(await reviewLabels(ctx)),
        none: await ctx.t("reviews.none", "Nothing waits for your review."),
        how: await ctx.t(
          "reviews.how",
          "Under the rule Review, what an agent wants to change waits here and in its chat until you accept it.",
        ),
        lately: await ctx.t("reviews.lately", "Decided lately"),
        accepted: await ctx.t("reviews.accepted", "Accepted"),
        discarded: await ctx.t("reviews.discarded", "Discarded"),
        open: await ctx.t("reviews.open", "Open the chat"),
      };
    },
    components: () => [{ id: "root", component: CHAT_REVIEWS }],
  }),
  viewType({
    type: SESSION_TYPE,
    title: "Chat",
    icon: "messages-square",
    on: [ChatsChanged, WaitingChanged],
    // one for each tool's call: what it answered is shown there (`ShowAnswer`); and one for each
    // `view` block of the agent's messages, whose call runs as the page draws it. A chat goes on
    // growing: each message and each call has its own limit of views
    slots: ({ data }) => {
      const all: Record<string, ViewSlot> = {};
      shownSteps(data).forEach(({ call, event }, i) => {
        if (call) all[call] = { part: call };
        else if (event.role === "agent")
          for (const [name, slot] of Object.entries(slotsIn(event.text)))
            all[name] ??= { ...slot, part: `message ${i}` };
      });
      return all;
    },
    data: [
      "session",
      // whether it has no name yet: nothing was said in it
      "fresh",
      // the file of the page it is in ("": in none)
      "about",
      // the documents it rests on (`Rests`; null: every one), and whether it may be chosen here
      "rests",
      "choosing",
      // what its next message is for (`Mode`)
      "mode",
      // whether an answer can be kept as a note
      "noting",
      "events",
      // the calls of its agent that wait for the member's review (`WaitingCall`s)
      "waiting",
      "waitingFiles",
      "questions",
      // the elements of a previewed page that wait for the next message (`WaitingElement`)
      "chosen",
      "current",
      "labels",
      "status",
      // why nobody would answer (`silenceOf`)
      "silent",
      // each is its own frame, in this order: `busy` last, so that the page never sees a turn ended
      // without what became of it (it would send the next waiting message)
      "stopped",
      "unsent",
      "busy",
    ],
    async load(object, ctx) {
      const params = object.params as {
        user?: string;
        session?: string;
        about?: string;
        questions?: string[];
        collection?: string;
      };
      const user = String(params?.user ?? "");
      const { about } = params;
      const chats = ctx.get(Chats);
      const session = about
        ? (await chats.list(user)).find((s) => s.about === about)
        : await chats.find(user, String(params?.session ?? ""));
      // one about a page is made by its first message
      if (!session && !about) throw new Error(`No chat "${params?.session}"`);
      // its conversation was deleted: what was not answered in it goes too
      if (about && object.data.session && object.data.session !== session?.id)
        Object.assign(object.data, { status: "", stopped: false, unsent: [] });
      object.data.session = session?.id ?? "";
      object.data.about = about ?? "";
      object.data.rests = session?.rests ?? null;
      object.data.mode = session?.mode ?? "build";
      object.data.choosing = !!session && !!ctx.workspace.registry.command(ListCollections.id);
      // its tab says the session's title (the view type's, translated, until it has one)
      const name = about && shownPath(about).split("/").pop();
      object.data.fresh = !!session && isNew(session);
      object.data.title =
        session?.title ||
        (name
          ? await ctx.t("session.about", "About {name}", { name })
          : await ctx.t("session.untitled", "New chat"));
      object.data.noting = !!ctx.workspace.registry.command(NewNote.id);
      object.data.events = session ? await chats.events(user, session.id) : [];
      object.data.waiting = session
        ? waitingOf(
            await ctx.get(WaitingCalls).calls(user, inThread(session).thread ?? ""),
            (id) => ctx.workspace.registry.command(id)?.title,
          )
        : [];
      object.data.waitingFiles = session
        ? waitingFiles(await ctx.get(Drafts).entries(user, inThread(session).thread ?? ""))
        : [];
      // (after a sleep, an open view on a collection has those it was opened with, or none)
      const first = params?.questions ?? [];
      object.data.questions = about
        ? []
        : session?.rests
          ? (questionsAbout(ctx.workspace, user, session.rests.collection) ??
            (params?.collection === session.rests.collection ? first : []))
          : (ctx.get(Suggested).of(user) ?? (params?.collection ? [] : first));
      object.data.labels = {
        placeholder: about
          ? await ctx.t("session.placeholderPage", "Ask about this file")
          : ctx.workspace.registry.has(ProjectFiles.id)
            ? await ctx.t("session.placeholderFiles", "Ask anything, @ names a file")
            : await ctx.t("session.placeholder", "Ask anything"),
        send: await ctx.t("session.send", "Send"),
        stop: await ctx.t("session.stop", "Stop"),
        empty: await ctx.t("session.empty", "Start the conversation"),
        greeting: await ctx.t("session.greeting", "What can I help with?"),
        suggest: await ctx.t("session.suggest", "To start, for example:"),
        thinking: await ctx.t("session.thinking", "Thinking…"),
        you: await ctx.t("session.you", "You"),
        agent: await ctx.t("session.agent", "Agent"),
        tool: await ctx.t("session.tool", "Tool"),
        failed: await ctx.t("session.failed", "Failed"),
        keep: await ctx.t("session.keep", "Save as a page"),
        changed: await ctx.t("session.changed", "Files changed: {count}"),
        undone: await ctx.t("session.undone", "Files put back: {count}"),
        undo: await ctx.t("session.undo", "Undo"),
        redo: await ctx.t("session.redo", "Make the changes again"),
        moreFiles: await ctx.t("session.moreFiles", "and {count} more"),
        since: await ctx.t(
          "session.since",
          "Changed since this answer. Put back as well? What is there now would be replaced:",
        ),
        over: await ctx.t("session.over", "Put back as well"),
        leave: await ctx.t("session.leave", "Leave them"),
        notUndone: await ctx.t(
          "session.notUndone",
          "Undo puts files back. It does not undo what scripts stored, commits, deployments, or what was sent outside.",
        ),
        mode: await ctx.t("session.mode", "What the next message is for"),
        build: await ctx.t("session.build", "Build"),
        plan: await ctx.t("session.plan", "Plan"),
        planning: await ctx.t("session.planning", "Only reads, and answers with a plan"),
        buildThis: await ctx.t("session.buildThis", "Build this"),
        editPlan: await ctx.t("session.editPlan", "Edit the plan"),
        cancelEdit: await ctx.t("session.cancelEdit", "Cancel"),
        carryOut: await ctx.t("session.carryOut", "Carry out this plan."),
        carryOutEdited: await ctx.t(
          "session.carryOutEdited",
          "Carry out this plan, as I changed it:",
        ),
        chosen: await ctx.t("session.chosen", "Chosen in the preview"),
        letGo: await ctx.t("session.letGo", "Remove {name}"),
        refused: await ctx.t("session.refused", "Refused by you"),
        ...(await reviewLabels(ctx)),
        files: await ctx.t("session.files", "Files and folders"),
        noFiles: await ctx.t("session.noFiles", "No file of that name"),
        stopped: await ctx.t("session.stopped", "Stopped"),
        queued: await ctx.t("session.queued", "Will be sent after this answer"),
        unsent: await ctx.t("session.unsent", "Not answered"),
        retry: await ctx.t("session.retry", "Retry"),
        remove: await ctx.t("session.remove", "Remove"),
        note: await ctx.t("session.note", "Save as note"),
        noted: await ctx.t("session.noted", "Saved as a note"),
        choose: await ctx.t("session.choose", "Choose a model"),
        documents: await ctx.t("session.documents", "Documents this chat rests on"),
        allDocuments: await ctx.t("session.allDocuments", "All documents"),
        leftOut: await ctx.t("session.leftOut", "left out: {count}"),
        noCollections: await ctx.t(
          "session.noCollections",
          "No collections yet: View › Collections makes one.",
        ),
        noDocuments: await ctx.t("session.noDocuments", "It takes no document that you may read."),
        notRead: await ctx.t("session.notRead", "the search has not read it"),
      };
      object.data.silent = await silenceOf(ctx, String(object.params?.user ?? "")).catch(
        () => null,
      );
      object.data.status ??= "";
      object.data.busy ??= false;
      object.data.current ??= null;
      object.data.chosen ??= [];
      object.data.stopped ??= false;
      object.data.unsent ??= [];
    },
    components: () => [{ id: "root", component: CHAT_SESSION }],
    actions: {
      async send({ object, input, ctx, flush }) {
        const said = String(input.text ?? "");
        const { about } = object.params as { about?: string };
        const mode: Mode | undefined =
          input.mode === "plan" || input.mode === "build" ? input.mode : undefined;
        // made here, once there is something to keep
        if (!object.data.session && about && said.trim()) {
          const chats = ctx.get(Chats);
          const { id } = await chats.create(whose(ctx), "", Date.now(), about);
          object.data.session = id;
          // what was chosen before there was a session
          if (mode) await chats.mode(whose(ctx), id, mode);
        }
        const id = String(object.data.session ?? "");
        // a message sent again leaves those not answered; one gone from there was sent again or
        // removed already, from another tab
        if (input.retry !== undefined && !forget(object.data, input.retry)) return;
        object.data.stopped = false;
        takeStopped(ctx, id);
        const stream = streamKey();
        const shown = throttled(flush);
        const stop = ctx.workspace.registry.has(TurnStreams.id)
          ? ctx.get(TurnStreams).listen(stream, whose(ctx), (events) => {
              object.data.current = events;
              shown.push();
            })
          : () => {};
        object.data.busy = true;
        await flush();
        try {
          await ctx.runtime.run(SendMessage, { id, text: said, stream, ...(mode ? { mode } : {}) });
          object.data.status = "";
          object.data.stopped = takeStopped(ctx, id);
        } catch (e) {
          object.data.status = failure(e);
          // kept, to send again or remove: its text is nowhere else
          if (said.trim())
            object.data.unsent = [
              ...unsentOf(object.data),
              { id: stream, text: said, ...(mode ? { mode } : {}) },
            ];
        } finally {
          stop();
          shown.stop();
          // the turn is in `events` now (the reload after the action), written once
          object.data.current = null;
          object.data.busy = false;
        }
      },
      /** The settings, where the owner chooses the model. */
      async choose({ ctx }) {
        await ctx.runtime.run(ShowSettings, { group: MODEL_SETTINGS });
      },
      /** Reads again whether an agent answers here (the settings may have changed since). */
      async look() {},
      /** Drops a message that was not answered. */
      async forget({ object, input }) {
        forget(object.data, input.id);
        if (!unsentOf(object.data).length) object.data.status = "";
      },
      // no `stop`: an object's actions run one at a time, so one would wait for `send`; the client
      // half runs the StopSession command
    },
  }),
];
