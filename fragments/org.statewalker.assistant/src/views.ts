// The Chat view: one object per member (`params.user`, served to that member alone), their
// session's events, a message field (subscribers write it) and Send; a refused or failed send
// shows why. A turn streams into `current` while it runs (its rows so far, the agent's text
// growing, statewalker/statewalker-root#908) and `busy`; `events` is written once, at its end,
// when the server part announces the transcript's change (`on: [TranscriptChanged]`). A view
// without `params.user` (the shared one of earlier versions, restored from a snapshot) shows no
// session. Its tab's title and icon are its view type's.

import { viewType } from "@statewalker/core.kernel";
import { act, bind, column, field, list, row, text } from "@statewalker/core.kernel/a2ui";
import {
  CHAT_TYPE,
  Send,
  type SessionEvent,
  streamKey,
  TranscriptChanged,
  Transcripts,
  TurnStreams,
  throttled,
} from "./api.js";
import { whose } from "./commands.js";

export const views = () => [
  viewType({
    type: CHAT_TYPE,
    title: "Chat",
    icon: "messages-square",
    on: [TranscriptChanged],
    fields: ["text"],
    data: ["labels", "events", "rows", "current", "busy", "status"],
    async load(object, ctx) {
      const user = object.params.user;
      const events = typeof user === "string" ? await ctx.get(Transcripts).events(user) : [];
      object.data.labels = {
        text: await ctx.t("view.text", "Message"),
        send: await ctx.t("view.send", "Send"),
      };
      object.data.events = events;
      object.data.rows = events.map((e) => ({ who: e.role, text: e.text }));
      object.data.status ??= "";
      object.data.current ??= null;
      object.data.busy ??= false;
      object.fields.text ??= "";
    },
    components: () => [
      column("root", ["title", "rows", "current", "form", "status"]),
      text("title", bind("/title"), "h4"),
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
      async send({ object, ctx, flush }) {
        const said = String(object.fields.text ?? "");
        object.fields.text = "";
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
      },
    },
  }),
];
