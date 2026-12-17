// The Chat view: one object per runtime. The session's events, a message field (subscribers write
// it) and Send; a refused or failed send shows why.

import { viewType } from "@statewalker/core.kernel";
import { act, bind, column, field, list, row, text } from "@statewalker/core.kernel/a2ui";
import { CHAT_TYPE, Send } from "./api.js";
import type { Link } from "./server.js";

export const views = (f: Link) => [
  viewType({
    type: CHAT_TYPE,
    fields: ["text"],
    data: ["title", "labels", "events", "rows", "status"],
    async load(object) {
      const events = await f.server.events();
      object.data.title = "Chat";
      object.data.labels = { text: "Message", send: "Send" };
      object.data.events = events;
      object.data.rows = events.map((e) => ({ who: e.role, text: e.text }));
      object.data.status ??= "";
      object.fields.text ??= "";
    },
    components: () => [
      column("root", ["title", "rows", "form", "status"]),
      text("title", bind("/title"), "h4"),
      list("rows", "event", "/rows"),
      row("event", ["event.who", "event.text"]),
      text("event.who", bind("who"), "caption"),
      text("event.text", bind("text")),
      row("form", ["text", "send"]),
      field("text", bind("/labels/text"), bind("/text")),
      ...act("send", bind("/labels/send"), "send", {}, "primary"),
      text("status", bind("/status"), "caption"),
    ],
    actions: {
      async send({ object, scope }) {
        const said = String(object.fields.text ?? "");
        object.fields.text = "";
        try {
          await scope.runtime.run(Send, { text: said });
          object.data.status = "";
        } catch (e) {
          object.data.status = String((e as Error).message ?? e);
        }
      },
    },
  }),
];
