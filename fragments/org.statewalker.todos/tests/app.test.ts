// The todos on their own test application (statewalker-platform#338): the fragment and what it
// requires (system.l10n's L10n; the runtime's Views), in an app runtime of the in-process host,
// tested through their commands as every caller runs them.

import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import l10n from "@statewalker/system.l10n";
import { expect, test } from "vitest";
import { AddTodo, ClearTodos, ListTodos, MAX_TEXT, ShowTodos, TODOS_VIEW } from "../src/api.js";

// its runtime half and its server part, paired by its package's entries (`.`, `./server`)
const todos = await fragmentPackage(new URL("..", import.meta.url));

const todosApp = () => testApplication([l10n, todos]);

test("todos are added trimmed, listed oldest first, kept across a sleep, and cleared", async () => {
  const app = await todosApp();
  expect(await app.run(ListTodos)).toEqual({ items: [] });
  await app.run(AddTodo, { text: "milk" });
  expect(await app.run(AddTodo, { text: " bread " })).toEqual({ items: ["milk", "bread"] });
  app.sleep();
  expect(await app.run(ListTodos)).toEqual({ items: ["milk", "bread"] });
  expect(await app.run(ClearTodos)).toEqual({ items: [] });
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

test("agents list and add todos, never clear them", async () => {
  const app = await todosApp();
  const tools = ((await app.call("tools")) as { name: string }[]).map((t) => t.name);
  expect(tools.filter((t) => t.startsWith("org_statewalker_todos__")).sort()).toEqual([
    "org_statewalker_todos__add",
    "org_statewalker_todos__list",
  ]);
  app.sleep();
});

test("the Todos view adds the text typed, follows another caller's add, and clears", async () => {
  const app = await todosApp();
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
  await tab.act(surfaceId, "clear");
  await tab.until(() => tab.model(surfaceId).items.length === 0);
  app.sleep();
});
