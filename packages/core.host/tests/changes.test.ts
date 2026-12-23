// The hub's typed changes and its surfaces' tabs (ADR fragment-declaration-api, points 5 and 12;
// statewalker/statewalker-root#1007). A view type declares the changes that reload its open
// objects (`on`) and its tab's title and icon; the hub holds the one subscription to a workspace's
// changes (`Workspace.onPublish`), reloads each matching object once per turn however many
// changes came, and sends each surface its type's title and icon in its data model (`/surface`),
// so a page names a tab with no client half.

import { changeToken, changeWhen } from "@statewalker/core.sdk";
import { bind, text } from "@statewalker/core.sdk/a2ui";
import { reloadsOn, type ViewType } from "@statewalker/core.sdk/views";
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
    place: { zone: "aside", width: 320 },
    on: [TodoChanged.id],
    data: ["title", "n"],
    async load(view) {
      loads.set(view.id, (loads.get(view.id) ?? 0) + 1);
      if (loadMs) await new Promise((r) => setTimeout(r, loadMs));
      view.data.title = "Tâches"; // what core.sdk puts there: the title, translated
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
  // a list's own view: it reloads for a change of its list, or of every list (no `list`)
  const { change, when } = changeWhen(
    TodoChanged,
    (payload, params) => !payload.list || payload.list === params.list,
  );
  const List: ViewType = {
    type: "test/list",
    on: [{ change: change.id, when }],
    data: ["n"],
    async load(view) {
      loads.set(view.id, (loads.get(view.id) ?? 0) + 1);
      view.data.n = loads.get(view.id);
    },
    components: () => [text("root", "list")],
  };
  const types: Record<string, ViewType> = {
    [Todos.type]: Todos,
    [Plain.type]: Plain,
    [List.type]: List,
  };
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

test("a type's filter picks, from the payload and each object's params, the objects a change reloads", async () => {
  const { views, loads, settle } = setup();
  await views.open({ id: "home", type: "test/list", params: { list: "home" } });
  await views.open({ id: "work", type: "test/list", params: { list: "work" } });
  await views.open({ id: "all", type: "test/todos" });
  expect(views.changed(TodoChanged.id, { list: "home" }).sort()).toEqual(["all", "home"]);
  await settle();
  expect(Object.fromEntries(loads)).toEqual({ home: 2, work: 1, all: 2 });
  // a change of every list reloads each
  expect(views.changed(TodoChanged.id, {}).sort()).toEqual(["all", "home", "work"]);
  await settle();
  expect(Object.fromEntries(loads)).toEqual({ home: 3, work: 2, all: 3 });
});

test("reloadsOn: a change's id, or its id and a filter on the payload and the object's params", () => {
  const own = {
    change: "c",
    when: (p: unknown, params: Record<string, unknown>) =>
      (p as { run?: string }).run === params.run,
  };
  expect(reloadsOn(undefined, "c", {}, {})).toBe(false);
  expect(reloadsOn(["c"], "c", {}, {})).toBe(true);
  expect(reloadsOn(["d"], "c", {}, {})).toBe(false);
  expect(reloadsOn([own], "c", { run: "a" }, { run: "a" })).toBe(true);
  expect(reloadsOn([own], "c", { run: "a" }, { run: "b" })).toBe(false);
  expect(reloadsOn([own], "d", { run: "a" }, { run: "a" })).toBe(false);
  // the params are read only for a filter, and lazily
  let read = 0;
  const params = () => {
    read++;
    return { run: "a" };
  };
  expect(reloadsOn(["c"], "c", {}, params)).toBe(true);
  expect(read).toBe(0);
  expect(reloadsOn([own], "c", { run: "a" }, params)).toBe(true);
  expect(read).toBe(1);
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

test("a surface carries its type, and the type's tab title (as loaded), icon and place, if any", async () => {
  const { views } = setup();
  const { port1, port2 } = new MessageChannel();
  views.serve(port1);
  const tab = new Subscriber("tab", port2);
  await views.open({ id: "home", type: "test/todos" });
  await views.open({ id: "p", type: "test/plain" });
  await tab.until(() => tab.model("home")?.surface && tab.model("p")?.surface);
  expect(tab.model("home").surface).toEqual({
    type: "test/todos",
    title: "Tâches",
    icon: "list-todo",
    place: [{ zone: "aside", width: 320 }],
  });
  expect(tab.model("p").surface).toEqual({ type: "test/plain" });
  port1.close();
  port2.close();
});
