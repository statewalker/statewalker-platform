// The Chat view: one object per member (`params.user`, served to that member alone), their
// session's events, a message field (subscribers write it) and Send; a refused or failed send
// shows why. A turn streams into `current` while it runs (its rows so far, the agent's text
// growing, statewalker/statewalker-root#908) and `busy`; `events` is written once, at its end.
// A view without `params.user` (the shared one of earlier versions, restored from a
// snapshot) shows no session.

import { viewType } from "@statewalker/core.kernel";
import { act, bind, column, field, list, row, text } from "@statewalker/core.kernel/a2ui";
import { CHAT_TYPE, Send, type SessionEvent, TurnStreams, throttled } from "./api.js";
import type { Link } from "./server.js";

/** The turns streamed so far: each its own key of `TurnStreams`. */
let turns = 0;

export const views = (f: Link) => [
  viewType({
    type: CHAT_TYPE,
    fields: ["text"],
    data: ["title", "labels", "events", "rows", "current", "busy", "status"],
    async load(object) {
      const user = object.params.user;
      const events = typeof user === "string" ? await f.server.events(user) : [];
      object.data.title = "Chat";
      object.data.labels = { text: "Message", send: "Send" };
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
      row("form", ["text", "send"]),
      field("text", bind("/labels/text"), bind("/text")),
      ...act("send", bind("/labels/send"), "send", {}, "primary"),
      text("status", bind("/status"), "caption"),
    ],
    actions: {
      async send({ object, scope, flush }) {
        const said = String(object.fields.text ?? "");
        object.fields.text = "";
        const rows = (events: SessionEvent[]) => events.map((e) => ({ who: e.role, text: e.text }));
        const ws = scope.workspace;
        const stream = `${object.id}/${++turns}`;
        const shown = throttled(flush);
        const stop = ws.registry.has(TurnStreams.id)
          ? ws.require(TurnStreams).listen(stream, (events) => {
              object.data.current = rows(events);
              shown.push();
            })
          : () => {};
        object.data.busy = true;
        await flush();
        try {
          await scope.runtime.run(Send, { text: said, stream });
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
