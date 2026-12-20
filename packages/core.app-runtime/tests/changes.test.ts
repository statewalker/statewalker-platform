// Typed changes (core.kernel `changeToken`, `ViewType.on`): a view type declares which changes
// reload its open objects; the hub holds the one subscription. Only the objects whose test passes
// reload, once per turn however many changes came; a closed object is simply not listed.

import { changeToken } from "@statewalker/core.kernel";
import { text } from "@statewalker/core.kernel/a2ui";
import type { ViewType } from "@statewalker/core.kernel/views";
import { expect, test } from "vitest";
import { RuntimeViews } from "../src/index.js";

const TodoChanged = changeToken<{ list: string }>("test/todo-changed");
const Unrelated = changeToken<Record<string, never>>("test/unrelated");

function setup() {
  const loads = new Map<string, number>();
  const Todos: ViewType = {
    type: "todos",
    data: ["n"],
    on: [TodoChanged.when((view, change) => view.params.list === change.list)],
    async load(view) {
      loads.set(view.id, (loads.get(view.id) ?? 0) + 1);
      view.data.n = loads.get(view.id);
    },
    components: () => [text("root", "todos")],
  };
  const Plain: ViewType = {
    type: "plain",
    data: [],
    async load() {},
    components: () => [text("root", "plain")],
  };
  const types: Record<string, ViewType> = { todos: Todos, plain: Plain };
  const views = new RuntimeViews((t) => types[t], {} as never);
  const settle = () => new Promise((r) => setTimeout(r, 20));
  return { views, loads, settle };
}

test("only the objects whose type declares the change, and whose test passes, reload", async () => {
  const { views, loads, settle } = setup();
  await views.open({ id: "home", type: "todos", params: { list: "home" } });
  await views.open({ id: "work", type: "todos", params: { list: "work" } });
  await views.open({ id: "p", type: "plain" });
  expect(views.changed(TodoChanged.id, { list: "home" })).toEqual(["home"]);
  expect(views.changed(Unrelated.id, {})).toEqual([]);
  await settle();
  expect(loads.get("home")).toBe(2);
  expect(loads.get("work")).toBe(1);
});

test("a burst of changes reloads each object once", async () => {
  const { views, loads, settle } = setup();
  await views.open({ id: "home", type: "todos", params: { list: "home" } });
  for (let i = 0; i < 100; i++) views.changed(TodoChanged.id, { list: "home" });
  await settle();
  expect(loads.get("home")).toBe(2);
});

test("a closed object is not reloaded: nothing to unsubscribe", async () => {
  const { views, loads, settle } = setup();
  await views.open({ id: "home", type: "todos", params: { list: "home" } });
  views.remove("home");
  expect(views.changed(TodoChanged.id, { list: "home" })).toEqual([]);
  await settle();
  expect(loads.get("home")).toBe(1);
});

test("a test that throws counts as not interested", async () => {
  const loads: string[] = [];
  const Bad: ViewType = {
    type: "bad",
    data: [],
    on: [
      TodoChanged.when(() => {
        throw new Error("boom");
      }),
    ],
    async load(view) {
      loads.push(view.id);
    },
    components: () => [text("root", "bad")],
  };
  const views = new RuntimeViews((t) => (t === "bad" ? Bad : undefined), {} as never);
  await views.open({ id: "b", type: "bad" });
  expect(views.changed(TodoChanged.id, { list: "x" })).toEqual([]);
});
