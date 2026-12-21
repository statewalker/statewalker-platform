// The hub's typed changes and its surfaces' tabs (ADR fragment-declaration-api, points 5 and 12;
// statewalker/statewalker-root#1007). A view type declares the changes that reload its open
// objects (`on`) and its tab's title and icon; the hub holds the one subscription to a workspace's
// changes (`Workspace.onPublish`), reloads each matching object once per turn however many
// changes came, and sends each surface its type's title and icon in its data model (`/surface`),
// so a page names a tab with no client half.

import { changeToken } from "@statewalker/core.kernel";
import { bind, text } from "@statewalker/core.kernel/a2ui";
import type { ViewType } from "@statewalker/core.kernel/views";
import { expect, test } from "vitest";
import { RuntimeViews } from "../src/index.js";
import { Subscriber } from "../src/testing.js";

const TodoChanged = changeToken<{ list: string }>("test/todo-changed");
const Unrelated = changeToken("test/unrelated");

function setup(loadMs = 0) {
  const loads = new Map<string, number>();
  const Todos: ViewType = {
    type: "test/todos",
    title: "Todos",
    icon: "list-todo",
    on: [TodoChanged.id],
    data: ["title", "n"],
    async load(view) {
      loads.set(view.id, (loads.get(view.id) ?? 0) + 1);
      if (loadMs) await new Promise((r) => setTimeout(r, loadMs));
      view.data.title = "Tâches"; // what the kernel puts there: the title, translated
      view.data.n = loads.get(view.id);
    },
    components: () => [text("root", bind("/title"))],
  };
  const Plain: ViewType = {
    type: "test/plain",
    data: ["title"],
    async load(view) {
      loads.set(view.id, (loads.get(view.id) ?? 0) + 1);
      view.data.title = "Not a tab's title";
    },
    components: () => [text("root", "plain")],
  };
  const types: Record<string, ViewType> = { [Todos.type]: Todos, [Plain.type]: Plain };
  const views = new RuntimeViews((t) => types[t], {} as never);
  /** Lets the turn end and the reloads it scheduled run. */
  const settle = () => new Promise((r) => setTimeout(r, 60));
  return { views, loads, settle };
}

test("a change reloads only the open objects whose type declares it", async () => {
  const { views, loads, settle } = setup();
  await views.open({ id: "home", type: "test/todos" });
  await views.open({ id: "work", type: "test/todos" });
  await views.open({ id: "p", type: "test/plain" });
  expect(views.changed(TodoChanged.id, { list: "home" }).sort()).toEqual(["home", "work"]);
  expect(views.changed(Unrelated.id, {})).toEqual([]);
  await settle();
  expect(Object.fromEntries(loads)).toEqual({ home: 2, work: 2, p: 1 });
});

test("many changes in one turn reload each object once", async () => {
  const { views, loads, settle } = setup();
  await views.open({ id: "home", type: "test/todos" });
  for (let i = 0; i < 100; i++) views.changed(TodoChanged.id, { list: "home" });
  await settle();
  expect(loads.get("home")).toBe(2);
  // a later turn reloads again
  views.changed(TodoChanged.id, { list: "home" });
  await settle();
  expect(loads.get("home")).toBe(3);
});

test("changes that come while a reload runs reload once more after it, not once each", async () => {
  const { views, loads } = setup(50); // a load that waits, as one reading its server part
  await views.open({ id: "home", type: "test/todos" });
  views.changed(TodoChanged.id, { list: "home" });
  // a command that announces a change after each of its awaited steps, while the reload runs
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setTimeout(r, 0));
    views.changed(TodoChanged.id, { list: "home" });
  }
  await new Promise((r) => setTimeout(r, 200));
  expect(loads.get("home")).toBe(3);
});

test("a closed object is not reloaded: nothing to unsubscribe", async () => {
  const { views, loads, settle } = setup();
  await views.open({ id: "home", type: "test/todos" });
  views.changed(TodoChanged.id, { list: "home" });
  views.remove("home");
  await settle();
  expect(loads.get("home")).toBe(1);
});

test("a surface carries its type's tab title (as loaded) and icon; a type without them has none", async () => {
  const { views } = setup();
  const { port1, port2 } = new MessageChannel();
  views.serve(port1);
  const tab = new Subscriber("tab", port2);
  await views.open({ id: "home", type: "test/todos" });
  await views.open({ id: "p", type: "test/plain" });
  await tab.until(() => tab.model("home")?.surface && tab.model("p"));
  expect(tab.model("home").surface).toEqual({ title: "Tâches", icon: "list-todo" });
  expect(tab.model("p").surface).toBeUndefined();
  port1.close();
  port2.close();
});
