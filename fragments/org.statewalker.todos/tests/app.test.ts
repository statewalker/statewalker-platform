// The todos on their own test application: the fragment and what it
// requires (system.l10n's L10n; the runtime's Views), in an app runtime of the in-process host,
// tested through their commands as every caller runs them.

import { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { dialogsView, FindThings, ShowWorkbench } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import {
  AddTodo,
  ClearTodos,
  FinishTodo,
  ListTodos,
  MAX_TEXT,
  ShowTodos,
  TODOS_VIEW,
} from "../src/api.js";

// its runtime half and its server part, paired by its package's entries (`.`, `./server`)
const todos = await fragmentPackage(new URL("..", import.meta.url));

const todosApp = () => testApplication([l10n, todos]);

/** Answers the question on `user`'s page, once it is there: `title` is its title. */
async function answer(tab: Subscriber, user: string, title: string, choice = "yes") {
  const box = dialogsView(user);
  // biome-ignore lint/suspicious/noExplicitAny: a view's data
  const dialog = (): any => tab.model(box)?.dialog;
  await tab.until(() => dialog()?.title === title);
  await tab.act(box, "answer", { id: dialog().id, choice, values: {} });
}

test("todos are added trimmed, listed oldest first, kept across a sleep, and cleared", async () => {
  const app = await todosApp();
  expect(await app.run(ListTodos)).toEqual({ items: [] });
  await app.run(AddTodo, { text: "milk" });
  expect(await app.run(AddTodo, { text: " bread " })).toEqual({ items: ["milk", "bread"] });
  app.sleep();
  expect(await app.run(ListTodos)).toEqual({ items: ["milk", "bread"] });
  expect(await app.run(ClearTodos, { confirm: false })).toEqual({ items: [] });
  expect(await app.run(ListTodos)).toEqual({ items: [] });
  app.sleep();
});

test("a blank or too long todo is refused, and says why", async () => {
  const app = await todosApp();
  await expect(app.run(AddTodo, { text: "  " })).rejects.toThrow(/1 to 200/);
  await expect(app.run(AddTodo, { text: "x".repeat(MAX_TEXT + 1) })).rejects.toThrow(/1 to 200/);
  expect(await app.run(ListTodos)).toEqual({ items: [] });
  app.sleep();
});

test("a todo is finished by its text, put back, and one that is not there is refused", async () => {
  const app = await todosApp();
  for (const text of ["milk", "bread"]) await app.run(AddTodo, { text });
  expect(await app.run(FinishTodo, { text: "milk" })).toEqual({ items: ["bread"], done: ["milk"] });
  app.sleep();
  expect(await app.run(ListTodos)).toEqual({ items: ["bread"], done: ["milk"] });
  await expect(app.run(FinishTodo, { text: "milk" })).rejects.toMatchObject({
    code: "no-such-todo",
    message: 'The list has no todo "milk"',
  });
  expect(await app.run(FinishTodo, { text: "milk", done: false })).toEqual({
    items: ["bread", "milk"],
  });
  await app.run(FinishTodo, { text: "bread" });
  expect(await app.run(ClearTodos, { confirm: false })).toEqual({ items: [] });
  app.sleep();
});

test("agents list, add and finish todos, never clear them", async () => {
  const app = await todosApp();
  const tools = ((await app.call("tools")) as { name: string }[]).map((t) => t.name);
  expect(tools.filter((t) => t.startsWith("org_statewalker_todos__")).sort()).toEqual([
    "org_statewalker_todos__add",
    "org_statewalker_todos__finish",
    "org_statewalker_todos__list",
  ]);
  app.sleep();
});

test("the Todos view adds the text typed, follows another caller's add, finishes, and clears", async () => {
  const app = await testApplication([l10n, workbench, todos], { owner: "alice" });
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await app.run(ShowTodos);
  expect(surfaceId).toBe(TODOS_VIEW);
  await tab.until(() => tab.model(surfaceId)?.labels);
  await tab.write(surfaceId, "/text", "eggs");
  await tab.act(surfaceId, "add");
  await tab.until(() => tab.model(surfaceId).items?.length === 1);
  expect(tab.model(surfaceId).items).toEqual(["eggs"]);
  await app.run(AddTodo, { text: "jam" });
  await tab.until(() => tab.model(surfaceId).items.length === 2);
  // each row's button: the first todo is done, then not done after all
  const [eggs] = tab.model(surfaceId).rows;
  await tab.act(surfaceId, "finish", { text: eggs.text, done: eggs.done });
  await tab.until(() => tab.model(surfaceId).items.length === 1);
  const finished = tab.model(surfaceId).rows[1];
  expect(finished).toMatchObject({ text: "eggs", shown: "✓ eggs", label: "Not done", done: false });
  await tab.act(surfaceId, "finish", { text: finished.text, done: finished.done });
  await tab.until(() => tab.model(surfaceId).items.length === 2);
  await app.run(ShowWorkbench);
  const kept = tab.act(surfaceId, "clear");
  await answer(tab, "alice", "Clear all todos?", "cancel");
  await kept;
  expect((await app.run(ListTodos)).items).toHaveLength(2);
  const cleared = tab.act(surfaceId, "clear");
  await answer(tab, "alice", "Clear all todos?");
  await cleared;
  await tab.until(() => tab.model(surfaceId).items.length === 0);
  app.sleep();
});

test("Clear is there while there is something to clear, and its notice puts all of it back", async () => {
  const app = await testApplication([l10n, workbench, todos], { owner: "alice" });
  const tab = new Subscriber("tab", await app.connect());
  await app.run(ShowWorkbench);
  const { surfaceId } = await app.run(ShowTodos);
  await tab.until(() => tab.model(surfaceId)?.empty === "Nothing to do");
  expect(tab.model(surfaceId).clearable).toEqual([]);
  for (const text of ["milk", "bread", "eggs"]) await app.run(AddTodo, { text });
  await app.run(FinishTodo, { text: "bread" });
  await tab.until(() => tab.model(surfaceId).clearable.length === 2);
  const clearing = tab.act(surfaceId, "clear");
  await answer(tab, "alice", "Clear all todos?");
  await clearing;
  expect(await app.run(ListTodos)).toEqual({ items: [] });
  await app.run(AddTodo, { text: "new" });
  const notes = () => tab.model(dialogsView("alice"))?.notifications ?? [];
  await tab.until(() => notes().length === 1);
  const { command, args } = notes()[0].actions[0];
  await tab.act(dialogsView("alice"), "run", { command, args });
  expect(await app.run(ListTodos)).toEqual({ items: ["milk", "eggs", "new"], done: ["bread"] });
  app.sleep();
});

test("a todo that comes while the question stands goes with the others, and comes back with them", async () => {
  const app = await testApplication([l10n, workbench, todos], { owner: "alice" });
  const tab = new Subscriber("tab", await app.connect());
  await app.run(ShowWorkbench);
  await app.run(AddTodo, { text: "milk" });
  const clearing = app.run(ClearTodos, {});
  await tab.until(() => tab.model(dialogsView("alice"))?.dialog);
  await app.run(AddTodo, { text: "bread" });
  await answer(tab, "alice", "Clear all todos?");
  expect(await clearing).toEqual({ items: [] });
  const notes = () => tab.model(dialogsView("alice"))?.notifications ?? [];
  await tab.until(() => notes().length === 1);
  expect(notes()[0].actions[0].args).toEqual({ items: ["milk", "bread"], done: [] });
  app.sleep();
});

test("Clear Finished leaves what is still to do; Undo puts the finished back", async () => {
  const app = await testApplication([l10n, workbench, todos], { owner: "alice" });
  const tab = new Subscriber("tab", await app.connect());
  await app.run(ShowWorkbench);
  const { surfaceId } = await app.run(ShowTodos);
  for (const text of ["milk", "bread"]) await app.run(AddTodo, { text });
  await tab.until(() => tab.model(surfaceId)?.clearable.length === 1);
  await app.run(FinishTodo, { text: "bread" });
  await tab.until(() => tab.model(surfaceId).clearable.length === 2);
  const [first] = tab.model(surfaceId).clearable;
  expect(first).toEqual({ label: "Clear Finished", finished: true });
  const clearing = tab.act(surfaceId, "clear", { finished: first.finished });
  await answer(tab, "alice", "Clear the finished todos?");
  await clearing;
  expect(await app.run(ListTodos)).toEqual({ items: ["milk"] });
  const notes = () => tab.model(dialogsView("alice"))?.notifications ?? [];
  await tab.until(() => notes().length === 1);
  const { command, args } = notes()[0].actions[0];
  await tab.act(dialogsView("alice"), "run", { command, args });
  expect(await app.run(ListTodos)).toEqual({ items: ["milk"], done: ["bread"] });
  app.sleep();
});

test("todos are found by their words, the finished too, each opening the list", async () => {
  const app = await testApplication([l10n, workbench, todos], { owner: "alice" });
  for (const text of ["Buy milk", "Call Ada", "Return the milk bottle"])
    await app.run(AddTodo, { text });
  await app.run(FinishTodo, { text: "Buy milk" });
  const todo = { kind: "Todo", icon: "list-todo", command: ShowTodos.id };
  expect(await app.run(FindThings, { query: "MILK" })).toEqual({
    found: [
      { title: "Return the milk bottle", ...todo },
      { title: "✓ Buy milk", ...todo },
    ],
  });
  await expect(app.run(FindThings, { query: " " })).rejects.toThrow();
  app.sleep();
});
