// Where a view goes on a real DockView (statewalker/statewalker-root#1059): the order of who places
// it, the view it opens beside, and what a view opened later makes of it.

import { createDockview, type DockviewApi } from "dockview-react";
import { beforeEach, expect, it } from "vitest";
import {
  addBeside,
  assistantSpot,
  lastPane,
  opensBehind,
  oppositeOf,
  placingOrder,
  spotFor,
  spotOpposite,
  workedIn,
} from "../../src/shell/dock.js";
import { pageSurfaces } from "../../src/shell/surfaces.js";
import { followWriting } from "../../src/shell/writing.js";

// jsdom has none; the dock is laid out by hand
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

pageSurfaces.add({ match: "half-side", zone: "side" });
pageSurfaces.add({ match: "half-placed", zone: "side" });
pageSurfaces.add({ match: (id) => id.startsWith("chat-"), listed: true });
const type = (type: string, place?: unknown[]) => ({
  surface: { type, ...(place ? { place } : {}) },
});
const models: Record<string, unknown> = {
  n1: type("test/note"),
  n2: type("test/note"),
  outline: type("test/outline", [
    { beside: "test/note", side: "end", width: 200 },
    { zone: "aside" },
  ]),
  "half-placed": type("test/placed", [{ zone: "aside" }]),
  props: type("test/props", [{ zone: "aside" }]),
  nav: type("test/nav", [{ zone: "side" }]),
  tools: type("test/tools", [{ zone: "floating" }]),
};
const client = { model: (id: string) => models[id] } as never;

let api: DockviewApi;
const spot = (id: string, recent: string[] = []) => spotFor(api, client, "ltr", recent, id);
const open = (id: string, recent?: string[]) => {
  const { floating, position, zone } = spot(id, recent);
  api.addPanel({
    id,
    component: "view",
    params: { surfaceId: id, ...(zone ? { zone } : {}) },
    ...(floating ? { floating } : position ? { position } : {}),
  });
};
const groups = () => api.groups.map((g) => g.panels.map((p) => p.id));

beforeEach(() => {
  const element = document.createElement("div");
  document.body.append(element);
  api = createDockview(element, {
    createComponent: () => ({ element: document.createElement("div"), init() {} }),
  });
  api.layout(1000, 600);
});

it("goes by the layout, then the view type, then the client half, then the centre", () => {
  open("n1");
  expect(spot("half-side").position).toEqual({ referencePanel: "n1", direction: "left" });
  expect(spot("half-placed")).toMatchObject({
    zone: "aside",
    position: { referencePanel: "n1", direction: "right" },
  });
  pageSurfaces.place("half-placed", "side");
  expect(spot("half-placed").position).toEqual({ referencePanel: "n1", direction: "left" });
  expect(spot("half-placed").zone).toBeUndefined();
  expect(spot("n2").position).toEqual({ referencePanel: "n1", direction: "within" });
});

it("opens beside the view of the type last in front, and is no place for the next editor", () => {
  open("n1");
  open("n2");
  expect(spot("outline", ["n2", "n1"])).toMatchObject({
    position: { referencePanel: "n2", direction: "right" },
    zone: "beside",
    width: 200,
  });
  expect(spot("outline", ["n1", "n2"]).position).toMatchObject({ referencePanel: "n1" });
  open("outline", ["n2", "n1"]);
  open("n3");
  expect(groups()).toContainEqual(["n1", "n2", "n3"]);
  expect(groups()).toContainEqual(["outline"]);
});

it("places the views that go beside others after them", () => {
  expect(placingOrder(["outline", "n1", "props"], client)).toEqual(["n1", "props", "outline"]);
});

it("keeps each zone's column apart with no editor and no home, and never opens in a window", () => {
  open("props");
  open("n1");
  expect(groups()).toEqual(expect.arrayContaining([["props"], ["n1"]]));

  for (const p of [...api.panels]) p.api.close();
  open("nav");
  open("props");
  expect(groups()).toEqual(expect.arrayContaining([["nav"], ["props"]]));

  for (const p of [...api.panels]) p.api.close();
  open("nav");
  open("tools"); // floats, and is in front
  open("n1");
  expect(groups()).toEqual(expect.arrayContaining([["nav"], ["tools"], ["n1"]]));
  expect(api.getPanel("n1")?.group.api.location.type).toBe("grid");
});

it("knows the document worked in when a side panel is in front, as after a reload", () => {
  open("n1");
  open("nav");
  open("props");
  const saved = api.toJSON();
  api.clear();
  api.fromJSON(saved);
  expect(api.activePanel?.id).toBe("props");
  expect(workedIn(api, [])).toBe("n1");
  // two in front in the centre: the latest
  api.addPanel({
    id: "n2",
    component: "view",
    params: { surfaceId: "n2" },
    position: { referencePanel: "n1", direction: "below" },
  });
  expect(workedIn(api, ["props", "n2", "n1"])).toBe("n2");
  // a window over them is beside the work, unless it shows a file
  for (const id of ["help", "editor:a"])
    api.addPanel({ id, component: "view", params: { surfaceId: id }, floating: true });
  expect(workedIn(api, ["help", "n2"])).toBe("n2");
  expect(workedIn(api, ["editor:a", "n2"])).toBe("editor:a");
  api.clear();
  open("nav");
  expect(workedIn(api, ["n1"])).toBeUndefined();
});

it("opens a file opposite the pane it comes from, which is never covered", () => {
  pageSurfaces.add({ match: "left", opposite: "right" });
  pageSurfaces.add({
    match: "right",
    opposite: "left",
    group: { id: "right", direction: "end" },
  });
  const openers = new Map<string, string>();
  const opposite = (pane: string, dir: "ltr" | "rtl" = "ltr") =>
    spotOpposite(api, pane, (id) => openers.get(id), dir);
  open("left");
  // alone: the centre splits, on the side of the other
  expect(opposite("left")).toEqual({ referencePanel: "left", direction: "right" });
  expect(opposite("left", "rtl")).toEqual({ referencePanel: "left", direction: "left" });
  open("right");
  expect(groups()).toEqual([["left"], ["right"]]);
  expect(opposite("left")).toEqual({ referencePanel: "right", direction: "within" });
  expect(opposite("right")).toEqual({ referencePanel: "left", direction: "within" });
  expect(lastPane(api, ["n1", "right", "left"])).toBe("right");
  // the other closed: a file opened from this one still tells its side
  const file = "editor:resource://notes/a.md";
  api.addPanel({
    id: file,
    component: "view",
    params: { surfaceId: file },
    position: { referencePanel: "right" },
  });
  openers.set(file, "left");
  api.getPanel("right")?.api.close();
  expect(oppositeOf(api, "left", (id) => openers.get(id))?.id).toBe(file);
  expect(opposite("left")).toEqual({ referencePanel: file, direction: "within" });
  // and so does one opened from the explorer, which no pane opened: no column for each file
  openers.clear();
  expect(opposite("left")).toEqual({ referencePanel: file, direction: "within" });
  // where the other pane comes back
  expect(spotOpposite(api, "left", () => undefined, "rtl")?.direction).toBe("within");
  // a view that is no pane has no opposite
  expect(opposite(file)).toBeUndefined();
});

it("a layout's tab beside a view opened with it goes behind that one, and its column takes its width back", () => {
  pageSurfaces.place("lead", [{ zone: "aside", width: 300 }]);
  pageSurfaces.place("mate", [{ beside: "test/lead", side: "tab" }]);
  models.lead = type("test/lead");
  models.mate = type("test/mate");
  open("lead");
  const at = spot("mate");
  expect(opensBehind(api, "mate", at, ["lead", "mate"])).toBe(true);
  // opened later, by the person: in front
  expect(opensBehind(api, "mate", at, ["mate"])).toBe(false);
  open("mate");
  // a file's tab is no layout's
  open("n1");
  expect(opensBehind(api, "n2", spot("n2"), ["n1", "n2"])).toBe(false);
});

it("opens behind the view the person writes in, and in front of any other", () => {
  const off = followWriting();
  open("n1");
  const at = { position: { referencePanel: "n1", direction: "within" as const } };
  const behind = () => opensBehind(api, "n2", at, ["n2"]);
  const view = document.body.appendChild(document.createElement("div"));
  Object.assign(view.dataset, { panel: "n1", panelId: "n1" });
  const text = view.appendChild(document.createElement("textarea"));
  const key = (key: string, more = {}) =>
    text.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...more }));
  const type = () => text.dispatchEvent(new InputEvent("input", { bubbles: true }));
  text.focus();
  expect(behind()).toBe(false);
  key("a");
  type();
  expect(behind()).toBe(true);
  expect(opensBehind(api, "n2", {}, ["n2"])).toBe(true);
  // a window over the page, and a place of its own, cover nothing that is written
  expect(opensBehind(api, "n2", { floating: {} } as never, ["n2"])).toBe(false);
  // what a key or a click does may open a view: it comes to the front
  for (const act of [
    () => key("Enter"),
    () => key("k", { ctrlKey: true }),
    () => text.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })),
  ]) {
    type();
    act();
    expect(behind()).toBe(false);
  }
  // the editor of a page writes a letter or a new line itself: no `input` tells it
  const before = (inputType: string, on: HTMLElement = text) =>
    on.dispatchEvent(new InputEvent("beforeinput", { bubbles: true, inputType }));
  for (const how of ["insertText", "insertParagraph"]) {
    key("Enter");
    before(how);
    expect(behind()).toBe(true);
  }
  // Enter in a field of one line sends it
  const field = view.appendChild(document.createElement("input"));
  key("Enter");
  before("insertLineBreak", field);
  expect(behind()).toBe(false);
  type();
  text.blur();
  expect(behind()).toBe(false);
  view.remove();
  off();
});

it("a column added later takes its room from the centre: the one at the other side stays as wide", () => {
  open("n1");
  open("nav");
  const nav = api.getPanel("nav");
  nav?.group.api.setSize({ width: 200 });
  const add = () => {
    open("props");
    return api.getPanel("props") as NonNullable<ReturnType<typeof api.getPanel>>;
  };
  const props = addBeside(api, add, { width: 300 }, "ltr");
  expect(props.group.api.width).toBe(300);
  expect(nav?.group.api.width).toBe(200);
});

it("keeps the assistant's chat in the middle and what it opens beside it", () => {
  const at = (id: string, recent: string[] = [], dir: "ltr" | "rtl" = "ltr") =>
    assistantSpot(api, id, recent, dir);
  expect(at("chat-1")).toBeUndefined();
  open("chat-1");
  expect(at("chat-2")).toEqual({ referencePanel: "chat-1", direction: "within" });
  expect(at("n1")).toEqual({ referencePanel: "chat-1", direction: "right" });
  expect(at("n1", [], "rtl")).toEqual({ referencePanel: "chat-1", direction: "left" });
  api.addPanel({
    id: "n1",
    component: "view",
    params: { surfaceId: "n1" },
    position: at("n1") as never,
  });
  // a file goes over the file, a chat over the chat, whatever was last in front
  expect(at("n2", ["chat-1", "n1"])).toEqual({ referencePanel: "n1", direction: "within" });
  expect(at("chat-2", ["n1", "chat-1"])).toEqual({
    referencePanel: "chat-1",
    direction: "within",
  });
  // the chats all closed, one opened again stands before the file
  api.removePanel(api.panels.find((p) => p.id === "chat-1") as never);
  expect(at("chat-2")).toEqual({ referencePanel: "n1", direction: "left" });
});
