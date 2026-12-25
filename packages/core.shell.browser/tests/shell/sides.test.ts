// The page's sides (sides.ts): what stands at each, and how one folds away and comes back; and where
// a view goes on a phone (phone.tsx).

import type { DockviewApi, DockviewGroupPanel } from "dockview-react";
import { expect, test, vi } from "vitest";
import { type PhoneView, phonePlace } from "../../src/shell/phone.js";
import { foldedIn, Sides, sidesOf } from "../../src/shell/sides.js";

test("what ends before the centre is at its start, what begins after it at its end", () => {
  const groups = [
    { id: "tree", left: 0, right: 300, main: false },
    { id: "search", left: 0, right: 301, main: false },
    { id: "file", left: 300, right: 900, main: true },
    { id: "below", left: 300, right: 900, main: false },
    { id: "outline", left: 900, right: 1200, main: false },
  ];
  expect(sidesOf(groups, "ltr")).toEqual({ start: ["tree", "search"], end: ["outline"] });
  expect(sidesOf(groups, "rtl")).toEqual({ start: ["outline"], end: ["tree", "search"] });
  expect(sidesOf(groups.slice(0, 2), "ltr")).toEqual({ start: [], end: [] });
});

/** A dock of groups side by side, each `[id, width, its panel]`. */
function dock(...widths: [id: string, width: number, main: boolean][]) {
  const listeners = new Set<() => void>();
  let left = 0;
  const groups = widths.map(([id, width, main]) => {
    const rect = { left, right: left + width };
    left += width;
    const group = {
      id,
      main,
      element: { getBoundingClientRect: () => rect, style: {} as CSSStyleDeclaration },
      activePanel: { api: { setActive: vi.fn() } },
      api: {
        location: { type: "grid" },
        isVisible: true,
        width,
        setVisible(visible: boolean) {
          group.api.isVisible = visible;
        },
        setSize: vi.fn(),
      },
    };
    return group;
  });
  const api = {
    groups,
    activeGroup: groups[0],
    getGroup: (id: string) => api.groups.find((g) => g.id === id),
    onDidLayoutChange(listener: () => void) {
      listeners.add(listener);
      return { dispose: () => listeners.delete(listener) };
    },
  };
  const sides = new Sides();
  const isMain = (group: DockviewGroupPanel) => (group as unknown as { main: boolean }).main;
  sides.connect(api as unknown as DockviewApi, "ltr", isMain);
  const visible = () => api.groups.filter((g) => g.api.isVisible).map((g) => g.id);
  return { api, sides, visible, changed: () => listeners.forEach((listener) => void listener()) };
}

test("a side folds with all its groups, and each is as wide as it was when it is back", () => {
  const { api, sides, visible } = dock(["tree", 280, false], ["file", 700, true]);
  expect([sides.stateOf("start"), sides.stateOf("end")]).toEqual(["open", ""]);
  const heard = vi.fn();
  sides.subscribe(heard);
  sides.toggle("start");
  expect(visible()).toEqual(["file"]);
  expect(sides.stateOf("start")).toBe("folded");
  expect(sides.folded()).toEqual({ start: { tree: 280 } });
  // the keys go to the file
  expect(api.groups[1]?.activePanel.api.setActive).toHaveBeenCalled();
  sides.toggle("start");
  expect(visible()).toEqual(["tree", "file"]);
  expect(api.groups[0]?.api.setSize).toHaveBeenCalledWith({ width: 280 });
  expect(heard).toHaveBeenCalledTimes(2);
});

test("a view asked for, or a centre left empty, unfolds a side", () => {
  const { api, sides, visible, changed } = dock(["tree", 280, false], ["file", 700, true]);
  sides.fold("start");
  sides.reveal("file");
  expect(visible()).toEqual(["file"]);
  sides.reveal("tree");
  expect(visible()).toEqual(["tree", "file"]);
  sides.fold("start");
  api.groups.pop();
  changed();
  expect(visible()).toEqual(["tree"]);
});

test("a kept arrangement comes back folded; a group hidden without a button shows", () => {
  const { api, sides, visible } = dock(
    ["tree", 280, false],
    ["file", 700, true],
    ["outline", 200, false],
  );
  for (const group of [api.groups[0], api.groups[2]]) group?.api.setVisible(false);
  sides.restore(foldedIn({ start: { tree: 280, gone: 100 }, end: "broken" }));
  expect(visible()).toEqual(["file", "outline"]);
  expect(api.groups.map((g) => g.element.style.visibility)).toEqual(["hidden", undefined, ""]);
  expect(sides.folded()).toEqual({ start: { tree: 280 } });
  expect(foldedIn(undefined)).toEqual({});
});

test("on a phone files are in front, the views of a side in its drawer", () => {
  const view = (id: string, more: Partial<PhoneView> = {}): PhoneView => ({
    id,
    type: `t/${id}`,
    zone: "main",
    places: [],
    ...more,
  });
  const views = [
    view("note"),
    view("tree", { zone: "side" }),
    view("outline", { places: [{ zone: "aside" }] }),
    view("links", { places: [{ beside: "t/outline", side: "tab" }] }),
    view("a", { places: [{ beside: "t/b", side: "tab" }] }),
    view("b", { places: [{ beside: "t/a", side: "tab" }] }),
    view("help", { zone: "side", places: [{ zone: "floating" }] }),
  ];
  expect(views.map((v) => phonePlace(v, views))).toEqual([
    "front",
    "start",
    "end",
    "end",
    "front",
    "front",
    "front",
  ]);
});
