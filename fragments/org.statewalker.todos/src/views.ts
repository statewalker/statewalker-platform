// The Todos view: one object per runtime. The text typed (a field subscribers write) and Add
// add a todo; Clear clears the list, for the user only (no agent has the command).

import { viewType } from "@statewalker/core.kernel";
import { act, bind, column, field, list, row, text } from "@statewalker/core.kernel/a2ui";
import { AddTodo, ClearTodos, TODOS_TYPE } from "./api.js";
import { textsOf } from "./commands.js";
import type { Link } from "./server.js";

export const views = (f: Link) => [
  viewType({
    type: TODOS_TYPE,
    fields: ["text"],
    data: ["title", "labels", "items", "rows", "empty", "status"],
    async load(object, { workspace }) {
      const t = await textsOf(workspace);
      const items = await f.server.list();
      object.data.title = t("view.title", "Todos");
      object.data.labels = {
        text: t("view.text", "New todo"),
        add: t("view.add", "Add"),
        clear: t("view.clear", "Clear"),
      };
      object.data.items = items;
      object.data.rows = items.map((text) => ({ text }));
      object.data.empty = items.length ? "" : t("view.empty", "Nothing to do");
      object.data.status ??= "";
      object.fields.text ??= "";
    },
    components: () => [
      column("root", ["title", "form", "empty", "rows", "actions", "status"]),
      text("title", bind("/title"), "h4"),
      row("form", ["text", "add"], { align: "end" }),
      field("text", bind("/labels/text"), bind("/text")),
      ...act("add", bind("/labels/add"), "add", {}, "primary"),
      text("empty", bind("/empty"), "caption"),
      list("rows", "todo", "/rows"),
      text("todo", bind("text")),
      row("actions", ["clear"]),
      ...act("clear", bind("/labels/clear"), "clear"),
      text("status", bind("/status"), "caption"),
    ],
    actions: {
      /** Adds the text typed, then empties the field; a refused one says why. */
      async add({ object, scope }) {
        try {
          await scope.runtime.run(AddTodo, { text: String(object.fields.text ?? "") });
          object.fields.text = "";
          object.data.status = "";
        } catch (e) {
          object.data.status = String((e as Error).message ?? e);
        }
      },
      async clear({ scope }) {
        await scope.runtime.run(ClearTodos, {});
      },
    },
  }),
];
