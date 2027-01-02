// The todos fragment, in the fragment declaration API: the user's todo list in its server part,
// reached only through its `Todos` adapter; a Todos view, its tab's title and icon its view type's
// (so no client half), reloaded by the change the server part announces; commands agents list,
// add and finish with (never clear). Its contributions are data (an array). It never imports the server part
// (src/server.ts, the `./server` entry): the host pairs the two halves.

import {
  adapter,
  type Ctx,
  command,
  defineFragment,
  fail,
  forward,
  isFailed,
  provide,
  Views,
  viewType,
} from "@statewalker/core.sdk";
import { act, bind, column, field, list, row, text } from "@statewalker/core.sdk/a2ui";
import { AgentContext, Questions } from "@statewalker/fragment.assistant/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Findable } from "@statewalker/system.workbench/api";
import { confirmed, offerUndo } from "@statewalker/system.workbench/undo";
import {
  AddTodo,
  ClearTodos,
  FinishTodo,
  ID,
  ListTodos,
  RestoreTodos,
  ShowTodos,
  TODOS_VIEW,
  Todos,
  TodosChanged,
  TodosView,
} from "./api.js";
import { listOf } from "./lists.js";

/** Both lists, as the caller reads them. */
const listed = async (ctx: Pick<Ctx, "get">, items?: string[]) => {
  const todos = ctx.get(Todos);
  return listOf(items ?? (await todos.list()), await todos.finished());
};

export default defineFragment({
  id: ID,
  title: "Todos",
  requires: [L10n, Views],
  contributes: [
    // the gateway: forwards these methods to the server part, as each call's caller
    adapter(Todos, forward("list", "add", "finished", "finish", "clear", "restore")),

    // handlers: each answers the list as `{ items }`
    command(ListTodos, (ctx) => listed(ctx)),
    command(AddTodo, async (ctx, { text }) => listed(ctx, await ctx.get(Todos).add(text))),
    command(FinishTodo, async (ctx, { text, done = true }) => {
      const items = await ctx.get(Todos).finish(text, done);
      return isFailed(items) ? fail(FinishTodo, "no-such-todo", { text }) : listed(ctx, items);
    }),
    command(ClearTodos, async (ctx, { finished = false, confirm = true }) => {
      const now = await listed(ctx);
      const count = (finished ? 0 : now.items.length) + (now.done?.length ?? 0);
      if (
        count &&
        confirm &&
        !(await confirmed(ctx, {
          title: finished
            ? await ctx.t("clear.title.finished", "Clear the finished todos?")
            : await ctx.t("clear.title", "Clear all todos?"),
          message: await ctx.t("clear.message", "Todos that go: {count}", { count }),
          undo: true,
          yes: await ctx.t("clear.yes", "Clear"),
        }))
      )
        return now;
      // what was there as it went: a todo may have come while the question stood
      const { items, done } = await ctx.get(Todos).clear(finished);
      if (items.length + done.length) {
        const said = finished
          ? await ctx.t("cleared.finished", "Finished todos cleared")
          : await ctx.t("cleared", "Todos cleared");
        await offerUndo(ctx, said, RestoreTodos, { items, done });
      }
      return listed(ctx);
    }),
    command(RestoreTodos, async (ctx, { items, done }) =>
      listed(ctx, await ctx.get(Todos).restore(items, done)),
    ),
    command(ShowTodos, async (ctx) => ({ surfaceId: await ctx.get(Views).open(TodosView) }), {
      menu: { menu: "view", order: 2, icon: "list-todo" },
    }),

    // the Todos view: one object per runtime. The text typed (a field subscribers write) and Add
    // add a todo; a todo's button finishes it, or puts a finished one back; Clear Finished and Clear All clear the list,
    // for the user only (no agent has the command)
    viewType({
      type: TodosView.type,
      title: "Todos",
      icon: "list-todo",
      place: { zone: "aside", width: 320 },
      on: [TodosChanged],
      fields: ["text"],
      data: ["labels", "items", "rows", "clearable", "empty", "status"],
      async load(object, ctx) {
        const { items, done = [] } = await listed(ctx);
        const [finish, reopen] = [
          await ctx.t("view.done", "Done"),
          await ctx.t("view.notDone", "Not done"),
        ];
        object.data.labels = {
          text: await ctx.t("view.text", "New todo"),
          add: await ctx.t("view.add", "Add"),
        };
        // each button is there while there is something it clears
        object.data.clearable = [
          ...(done.length
            ? [{ label: await ctx.t("view.clear-finished", "Clear Finished"), finished: true }]
            : []),
          ...(items.length
            ? [{ label: await ctx.t("view.clear-all", "Clear All"), finished: false }]
            : []),
        ];
        object.data.items = items;
        object.data.rows = [
          ...items.map((text) => ({ text, shown: text, label: finish, done: true })),
          ...done.map((text) => ({ text, shown: `✓ ${text}`, label: reopen, done: false })),
        ];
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
        row("todo", ["what", "finish"], { justify: "spaceBetween", align: "center" }),
        text("what", bind("shown")),
        ...act("finish", bind("label"), "finish", { text: bind("text"), done: bind("done") }),
        list("actions", "clear", "/clearable"),
        ...act("clear", bind("label"), "clear", { finished: bind("finished") }),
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
        /** Finishes a todo, or puts it back; one that is gone already says so. */
        async finish({ object, input, ctx }) {
          const finished = await ctx
            .command(FinishTodo)
            .settle({ text: String(input.text ?? ""), done: input.done !== false });
          object.data.status = "value" in finished ? "" : finished.error.message;
        },
        async clear({ input, ctx }) {
          await ctx.runtime.run(ClearTodos, { finished: input.finished === true });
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
        describe: (ctx) => listed(ctx),
      }),
    }),
    // found by the search and by Ctrl+P
    provide(Findable, {
      level: "workspace",
      create: () => ({
        id: TODOS_VIEW,
        find: async ({ run, texts }, query) => {
          const { items, done = [] } = await run(ListTodos, {});
          const t = await texts(ID);
          const kind = t("found.kind", "Todo");
          const wanted = query.toLowerCase();
          return [...items, ...done.map((text) => `✓ ${text}`)]
            .filter((text) => text.toLowerCase().includes(wanted))
            .map((title) => ({ title, kind, icon: "list-todo", command: ShowTodos.id }));
        },
      }),
    }),
    // what a new session can ask, once there is something to do
    provide(Questions, {
      level: "workspace",
      create: () => ({
        suggest: async (ctx) =>
          (await ctx.get(Todos).list()).length
            ? [
                (await ctx.get(L10n).translator(ID))(
                  "ask.first",
                  "What should I do first from my todos?",
                ),
              ]
            : [],
      }),
    }),
  ],
});
