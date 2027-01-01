// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id with its title, output and descriptions, agents get list, add and finish but never clear, its
// menu item is as before and its view's tab is its view type's (no client half).

import { fragmentPackage } from "@statewalker/core.host.node/testing";
import {
  contractProblems,
  declaredContributions,
  type MenuContribution,
  type ViewTypeContribution,
} from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";

test("the fragment is org.statewalker.todos, its api's ID", () => {
  expect(fragment.id).toBe(api.ID);
});

test("every command is under the fragment's id; agents get list, add and finish, not clear", () => {
  const commands = Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown })
    .filter((v) => typeof v === "object" && v?.kind === "command");
  for (const c of commands) expect(String(c.id).startsWith(`${api.ID}/`), String(c.id)).toBe(true);
  expect(api.ListTodos.expose).toContain("agent");
  expect(api.AddTodo.expose).toContain("agent");
  expect(api.FinishTodo.expose).toContain("agent");
  expect(api.ClearTodos.expose).toBeUndefined();
});

test("every command declares its title, its output and descriptions (statewalker/statewalker-root#1012)", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data: api.json is them as JSON", () => {
  for (const [name, value] of Object.entries(api))
    expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});

test("its menu item is as before; no client half: the Todos tab is the view type's", () => {
  const contributions = declaredContributions(fragment) ?? [];
  const menus = contributions.flatMap((c) => (c as { menus?: MenuContribution[] }).menus ?? []);
  expect(menus.map((m) => [m.menu, m.title, m.command, m.icon])).toEqual([
    ["view", "Todos", api.ShowTodos.id, "list-todo"],
  ]);
  expect(fragment.client).toBeUndefined();
  const type = contributions.find((c): c is ViewTypeContribution => c.kind === "viewType");
  expect(type).toMatchObject({ type: api.TODOS_TYPE, title: "Todos", icon: "list-todo" });
});

test("the runtime half stands alone; the package pairs it with its server part and version", async () => {
  expect(fragment.server).toBeUndefined();
  expect(fragment.version).toBeUndefined();
  const paired = await fragmentPackage(new URL("..", import.meta.url));
  expect(Object.keys(paired.server ?? {})).toEqual([
    "list",
    "add",
    "finished",
    "finish",
    "clear",
    "restore",
  ]);
  expect(paired.version).toBe("0.0.0");
});
