// The Hello view: one object per runtime, every connection sees it. A name typed in its field
// (a field subscribers write) and Greet run the `greet` command; it shows the greeting and the
// count, which the server half keeps.

import { viewType } from "@statewalker/core.kernel";
import { act, bind, column, field, row, text } from "@statewalker/core.kernel/a2ui";
import { Greet, HELLO_TYPE } from "./api.js";
import { textsOf } from "./commands.js";
import type { Link } from "./server.js";

export const views = (f: Link) => [
  viewType({
    type: HELLO_TYPE,
    fields: ["name"],
    data: ["title", "labels", "message", "count"],
    async load(object, { workspace }) {
      const t = await textsOf(workspace);
      const { count } = await f.server.greetings();
      object.data.title = t("view.title", "Hello");
      object.data.labels = { name: t("view.name", "Your name"), greet: t("view.greet", "Greet") };
      object.data.count = t("view.count", "Greetings so far: {count}", { count: String(count) });
      object.data.message ??= "";
      object.fields.name ??= "";
    },
    components: () => [
      column("root", ["title", "form", "message", "count"]),
      text("title", bind("/title"), "h4"),
      row("form", ["name", "greet"], { align: "end" }),
      field("name", bind("/labels/name"), bind("/name")),
      ...act("greet", bind("/labels/greet"), "greet", {}, "primary"),
      text("message", bind("/message")),
      text("count", bind("/count"), "caption"),
    ],
    actions: {
      /** Greets the name in the field; a refused name shows why. */
      async greet({ object, scope }) {
        try {
          const { message } = await scope.runtime.run(Greet, { name: String(object.fields.name) });
          object.data.message = message;
        } catch (e) {
          object.data.message = String((e as Error).message ?? e);
        }
      },
    },
  }),
];
