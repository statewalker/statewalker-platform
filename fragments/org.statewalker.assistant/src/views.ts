// The Chat view: one object per member (`params.user`, served to that member alone), their
// session's events, a message field (subscribers write it) and Send; a refused or failed send
// shows why. A turn streams into `current` while it runs (its rows so far, the agent's text
// growing, statewalker/statewalker-root#908) and `busy`; `events` is written once, at its end,
// when the server part announces the transcript's change (`on: [TranscriptChanged]`). A view
// without `params.user` (the shared one of earlier versions, restored from a snapshot) shows no
// session. Its tab's title and icon are its view type's.

import { viewType } from "@statewalker/core.sdk";
import { act, bind, column, field, list, row, text } from "@statewalker/core.sdk/a2ui";
import {
  CHAT_TYPE,
  Send,
  type SessionEvent,
  Suggested,
  streamKey,
  TranscriptChanged,
  Transcripts,
  TurnStreams,
  throttled,
} from "./api.js";
import { whose } from "./commands.js";

type ActionContext = Parameters<NonNullable<Parameters<typeof viewType>[0]["actions"]>[string]>[0];

/** Sends `said` as the caller's turn, its rows streamed into `current` while it runs. */
async function say({ object, ctx, flush }: ActionContext, said: string): Promise<void> {
  const rows = (events: SessionEvent[]) => events.map((e) => ({ who: e.role, text: e.text }));
  const stream = streamKey();
  const shown = throttled(flush);
  const stop = ctx.workspace.registry.has(TurnStreams.id)
    ? ctx.get(TurnStreams).listen(stream, whose(ctx), (events) => {
        object.data.current = rows(events);
        shown.push();
      })
    : () => {};
  object.data.busy = true;
  // the turn takes the first questions' place
  object.data.questions = [];
  object.data.suggest = "";
  await flush();
  try {
    await ctx.runtime.run(Send, { text: said, stream });
    object.data.status = "";
  } catch (e) {
    object.data.status = String((e as Error).message ?? e);
  } finally {
    stop();
    shown.stop();
    // the turn is in `events` now (the reload after the action), written once
    object.data.current = null;
    object.data.busy = false;
  }
}

export const views = () => [
  viewType({
    type: CHAT_TYPE,
    title: "Chat",
    icon: "messages-square",
    on: [TranscriptChanged],
    fields: ["text"],
    data: ["labels", "events", "rows", "questions", "suggest", "current", "busy", "status"],
    async load(object, ctx) {
      const user = object.params.user;
      const events = typeof user === "string" ? await ctx.get(Transcripts).events(user) : [];
      object.data.labels = {
        text: await ctx.t("view.text", "Message"),
        send: await ctx.t("view.send", "Send"),
      };
      object.data.events = events;
      object.data.rows = events.map((e) => ({ who: e.role, text: e.text }));
      // an empty session offers the first questions its `show` was given
      const given = (object.params.questions ?? []) as string[];
      const questions = events.length ? [] : (ctx.get(Suggested).of(String(user ?? "")) ?? given);
      object.data.questions = questions.map((text) => ({ text }));
      object.data.suggest = questions.length
        ? await ctx.t("view.suggest", "To start, for example:")
        : "";
      object.data.status ??= "";
      object.data.current ??= null;
      object.data.busy ??= false;
      object.fields.text ??= "";
    },
    components: () => [
      column("root", ["title", "suggest", "questions", "rows", "current", "form", "status"]),
      text("title", bind("/title"), "h4"),
      text("suggest", bind("/suggest"), "caption"),
      list("questions", "question", "/questions"),
      ...act("question", bind("text"), "ask", { text: bind("text") }),
      list("rows", "event", "/rows"),
      // the turn running now, its rows as they come
      list("current", "event", "/current"),
      row("event", ["event.who", "event.text"]),
      text("event.who", bind("who"), "caption"),
      text("event.text", bind("text")),
      row("form", ["text", "send"], { align: "end" }),
      field("text", bind("/labels/text"), bind("/text")),
      ...act("send", bind("/labels/send"), "send", {}, "primary"),
      text("status", bind("/status"), "caption"),
    ],
    actions: {
      async send(action) {
        const said = String(action.object.fields.text ?? "");
        action.object.fields.text = "";
        await say(action, said);
      },
      /** A first question, sent as if typed. */
      ask: (action) => say(action, String(action.input.text ?? "")),
    },
  }),
];
