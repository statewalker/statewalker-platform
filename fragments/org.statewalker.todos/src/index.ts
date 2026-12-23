// The todos fragment (the assistant application, statewalker/statewalker-root#847), in the
// fragment declaration API (ADR fragment-declaration-api, statewalker/statewalker-root#1012): the
// user's todo list in its server part, reached only through its `Todos` adapter; a Todos view,
// its tab's title and icon its view type's (so no client half), reloaded by the change the
// server part announces; commands agents list and add with (never clear). Its contributions are
// data (an array). It never imports the server part (src/server.ts, the `./server` entry): the
// host pairs the two halves.

import {
  adapter,
  command,
  defineFragment,
  forward,
  provide,
  Views,
  viewType,
} from "@statewalker/core.sdk";
import { act, bind, column, field, list, row, text } from "@statewalker/core.sdk/a2ui";
import { AgentContext, Questions } from "@statewalker/fragment.assistant/api";
import { L10n } from "@statewalker/system.l10n/api";
import {
  AddTodo,
  ClearTodos,
  ID,
  ListTodos,
  ShowTodos,
  TODOS_VIEW,
  Todos,
  TodosChanged,
  TodosView,
} from "./api.js";

export default defineFragment({
  id: ID,
  title: "Todos",
  requires: [L10n, Views],
  contributes: [
    // the gateway: forwards these methods to the server part, as each call's caller
    adapter(Todos, forward("list", "add", "clear")),

    // handlers: each answers the list as `{ items }`
    command(ListTodos, async (ctx) => ({ items: await ctx.get(Todos).list() })),
    command(AddTodo, async (ctx, { text }) => ({ items: await ctx.get(Todos).add(text) })),
    command(ClearTodos, async (ctx) => ({ items: await ctx.get(Todos).clear() })),
    command(ShowTodos, async (ctx) => ({ surfaceId: await ctx.get(Views).open(TodosView) }), {
      menu: { menu: "view", group: "5", icon: "list" },
    }),

    // the Todos view: one object per runtime. The text typed (a field subscribers write) and Add
    // add a todo; Clear clears the list, for the user only (no agent has the command)
    viewType({
      type: TodosView.type,
      title: "Todos",
      icon: "list",
      place: { zone: "aside", width: 320 },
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
    // what a new session can ask, once there is something to do
    provide(Questions, {
      level: "workspace",
      create: () => ({
        suggest: async (ctx) =>
          (await ctx.get(Todos).list()).length ? ["What should I do first from my todos?"] : [],
      }),
    }),
  ],
});
