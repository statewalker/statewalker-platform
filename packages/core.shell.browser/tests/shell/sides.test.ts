// The page's sides (sides.ts): what stands at each, and how one folds away and comes back; and where
// a view goes on a phone (phone.tsx).

import type { DockviewApi, DockviewGroupPanel } from "dockview-react";
import { expect, test, vi } from "vitest";
import { type PhoneView, phonePlace } from "../../src/shell/phone.js";
import { foldedIn, Sides, shareWidth, sidesOf } from "../../src/shell/sides.js";

test("what ends before the centre is at its start, what begins after it at its end", () => {
  const groups = [
    { id: "tree", left: 0, right: 300, top: 0, bottom: 400, main: false },
    { id: "search", left: 0, right: 301, top: 400, bottom: 800, main: false },
    { id: "above", left: 300, right: 900, top: 0, bottom: 100, main: false },
    { id: "file", left: 300, right: 900, top: 100, bottom: 600, main: true },
    { id: "problems", left: 300, right: 900, top: 600, bottom: 800, main: false },
    { id: "outline", left: 900, right: 1200, top: 0, bottom: 800, main: false },
  ];
  const below = ["problems"];
  expect(sidesOf(groups, "ltr")).toEqual({ start: ["tree", "search"], end: ["outline"], below });
  expect(sidesOf(groups, "rtl")).toEqual({ start: ["outline"], end: ["tree", "search"], below });
  expect(sidesOf(groups.slice(0, 2), "ltr")).toEqual({ start: [], end: [], below: [] });
});

/** A dock of groups side by side, each `[id, width, its panel]`. As in DockView, the last one shown
 * gets what the others leave, or gives what they take. */
function dock(...widths: [id: string, width: number, main: boolean][]) {
  const listeners = new Set<() => void>();
  const total = widths.reduce((n, [, width]) => n + width, 0);
  const fill = () => {
    const shown = groups.filter((g) => g.api.isVisible);
    const last = shown.at(-1);
    if (last) last.api.width += total - shown.reduce((n, g) => n + g.api.width, 0);
  };
  const groups = widths.map(([id, width, main]) => {
    const group = {
      id,
      main,
      element: {
        getBoundingClientRect: (): { left: number; right: number } => {
          const before = groups.slice(0, groups.indexOf(group)).filter((g) => g.api.isVisible);
          const left = before.reduce((n, g) => n + g.api.width, 0);
          return { left, right: left + group.api.width };
        },
        style: {} as CSSStyleDeclaration,
      },
      activePanel: { api: { setActive: vi.fn() } },
      api: {
        location: { type: "grid" },
        isVisible: true,
        width,
        setVisible(visible: boolean) {
          group.api.isVisible = visible;
          fill();
        },
        setSize({ width }: { width: number }) {
          group.api.width = width;
          fill();
        },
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
  expect(api.groups.map((g) => g.api.width)).toEqual([280, 700]);
  expect(heard).toHaveBeenCalledTimes(2);
});

test("only the centre gets narrower or wider, however often the sides fold", () => {
  const { api, sides } = dock(
    ["tree", 300, false],
    ["file", 420, true],
    ["links", 280, false],
    ["outline", 200, false],
  );
  const shown = () => api.groups.filter((g) => g.api.isVisible).map((g) => [g.id, g.api.width]);
  const all = shown();
  sides.fold("start");
  expect(shown()).toEqual([
    ["file", 720],
    ["links", 280],
    ["outline", 200],
  ]);
  sides.fold("end");
  sides.unfold("start");
  expect(shown()).toEqual([
    ["tree", 300],
    ["file", 900],
  ]);
  sides.unfold("end");
  expect(shown()).toEqual(all);
  for (let n = 0; n < 3; n++) {
    sides.toggle("end");
    sides.toggle("end");
  }
  expect(shown()).toEqual(all);
});

test("the files keep a width when the sides want it all", () => {
  const columns = [
    { width: 300, main: false },
    { width: 100, main: true },
    { width: 500, main: false },
  ];
  expect(shareWidth(columns, 900)).toEqual([300, 100, 500]);
  expect(shareWidth(columns, 500)).toEqual([150, 100, 250]);
  expect(shareWidth(columns.slice(1, 2), 500)).toEqual([500]);
});

test("a view that comes to the front by itself does not open its side", () => {
  const { api, sides, visible } = dock(["tree", 280, false], ["file", 700, true]);
  expect(sides.keepOut("tree")).toBe(false);
  sides.fold("start");
  expect(sides.keepOut("tree")).toBe(true);
  expect(api.groups[1]?.activePanel.api.setActive).toHaveBeenCalled();
  expect(visible()).toEqual(["file"]);
  // with no file there is nothing else to show
  api.groups[1]?.api.setVisible(false);
  expect(sides.keepOut("tree")).toBe(false);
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

test("a side the application opens starts folded, and is as wide as asked when it shows", () => {
  const { api, sides, visible } = dock(["file", 700, true], ["preview", 280, false]);
  const preview = api.groups[1] as unknown as DockviewGroupPanel;
  sides.foldNew("end", preview, 460);
  expect(visible()).toEqual(["file"]);
  expect([sides.stateOf("end"), sides.at("preview"), sides.at("file")]).toEqual([
    "folded",
    "end",
    undefined,
  ]);
  sides.reveal("preview");
  expect(visible()).toEqual(["file", "preview"]);
  expect(api.groups.map((g) => g.api.width)).toEqual([520, 460]);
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
