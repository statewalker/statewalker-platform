// The todos fragment (the assistant application, statewalker/statewalker-root#847), in the
// fragment declaration API (ADR fragment-declaration-api, statewalker/statewalker-root#1012): the
// user's todo list in its server part, reached only through its `Todos` adapter; a Todos view,
// its tab's title and icon its view type's (so no client half), reloaded by the change the
// server part announces; commands agents list and add with (never clear).

import {
  adapter,
  command,
  defineFragment,
  provide,
  Views,
  viewType,
} from "@statewalker/core.kernel";
import { act, bind, column, field, list, row, text } from "@statewalker/core.kernel/a2ui";
import { AgentContext } from "@statewalker/fragment.assistant/api";
import { L10n } from "@statewalker/system.l10n/api";
import {
  AddTodo,
  ClearTodos,
  ID,
  ListTodos,
  ShowTodos,
  TODOS_TYPE,
  TODOS_VIEW,
  Todos,
  type TodosApi,
  TodosChanged,
} from "./api.js";
import { server } from "./server.js";

export default defineFragment<typeof server>({
  id: ID,
  version: "1.0.0",
  title: "Todos",
  requires: [L10n, Views],
  server,
  contributes: () => [
    adapter<TodosApi, typeof server>(Todos, ({ server }) => ({
      list: () => server.list(),
      add: (text) => server.add(text.trim()),
      clear: () => server.clear(),
    })),

    command(ListTodos, async (ctx) => ({ items: await ctx.get(Todos).list() })),
    command(AddTodo, async (ctx, { text }) => ({ items: await ctx.get(Todos).add(text) })),
    command(ClearTodos, async (ctx) => ({ items: await ctx.get(Todos).clear() })),
    command(
      ShowTodos,
      async (ctx) => ({
        surfaceId: await ctx.get(Views).open({ id: TODOS_VIEW, type: TODOS_TYPE }),
      }),
      { menu: { menu: "view", group: "5", icon: "list" } },
    ),

    // the Todos view: one object per runtime. The text typed (a field subscribers write) and Add
    // add a todo; Clear clears the list, for the user only (no agent has the command)
    viewType({
      type: TODOS_TYPE,
      title: "Todos",
      icon: "list",
      on: [TodosChanged],
      fields: ["text"],
      data: ["labels", "items", "rows", "empty", "status"],
      async load(object, ctx) {
        const items = await ctx.get(Todos).list();
        object.data.labels = {
          text: await ctx.t("view.text", "New todo"),
          add: await ctx.t("view.add", "Add"),
          clear: await ctx.t("view.clear", "Clear"),
        };
        object.data.items = items;
        object.data.rows = items.map((text) => ({ text }));
        object.data.empty = items.length ? "" : await ctx.t("view.empty", "Nothing to do");
        object.data.status ??= "";
        object.fields.text ??= "";
      },
      components: () => [
        column("root", ["title", "form", "empty", "rows", "actions", "status"]),
        text("title", bind("/title"), "h4"),
        row("form", ["text", "add"]),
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
        async add({ object, ctx }) {
          try {
            await ctx.runtime.run(AddTodo, { text: String(object.fields.text ?? "") });
            object.fields.text = "";
            object.data.status = "";
          } catch (e) {
            object.data.status = String((e as Error).message ?? e);
          }
        },
        async clear({ ctx }) {
          await ctx.runtime.run(ClearTodos, {});
        },
      },
    }),

    // what the Todos view tells an agent that asks (the assistant's context point, A7), read as
    // the agent's caller
    provide(AgentContext, {
      level: "workspace",
      create: () => ({
        view: TODOS_VIEW,
        description: "The user's todo list",
        describe: async (ctx) => ({ items: await ctx.get(Todos).list() }),
      }),
    }),
  ],
});
