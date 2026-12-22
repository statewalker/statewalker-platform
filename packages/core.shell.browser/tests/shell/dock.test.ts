// Moving an open view on a real DockView (statewalker/statewalker-root#1060): where each choice puts
// it, what a view opened later makes of it, and that a move never closes the view.

import { createDockview, type DockviewApi } from "dockview-react";
import { beforeEach, expect, it } from "vitest";
import { moveTo, spotFor } from "../../src/shell/dock.js";
import { pageSurfaces } from "../../src/shell/surfaces.js";
import type { ChosenZone } from "../../src/shell/view-place.js";

// jsdom has none; the dock is laid out by hand
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

pageSurfaces.add({ match: "dock-files", zone: "side" });
const models: Record<string, unknown> = {
  "dock-tools": {
    surface: {
      type: "test/tools",
      place: [
        { zone: "aside", width: 200 },
        { zone: "floating", corner: "bottom-start", width: 180 },
      ],
    },
  },
};
const client = { model: (id: string) => models[id] } as never;

let api: DockviewApi;
let removed: string[];
const spot = (id: string, chosen?: ChosenZone) => spotFor(api, client, "ltr", [], id, chosen);
const open = (id: string, chosen?: ChosenZone) => {
  const { floating, position, zone } = spot(id, chosen);
  api.addPanel({
    id,
    component: "view",
    params: { surfaceId: id, ...(zone ? { zone } : {}) },
    ...(floating ? { floating } : position ? { position } : {}),
  });
};
const move = (id: string, chosen?: ChosenZone) => {
  const panel = api.getPanel(id);
  if (!panel) throw new Error(`no ${id}`);
  moveTo(api, panel, spot(id, chosen), "ltr");
};
const groupOf = (id: string) => api.getPanel(id)?.group.panels.map((p) => p.id);
const floats = (id: string) => api.getPanel(id)?.group.api.location.type === "floating";

beforeEach(() => {
  const element = document.createElement("div");
  document.body.append(element);
  api = createDockview(element, {
    createComponent: () => ({ element: document.createElement("div"), init() {} }),
  });
  api.layout(1000, 600);
  removed = [];
  api.onDidRemovePanel((p) => removed.push(p.id));
  for (const id of ["a", "b", "dock-files"]) open(id);
});

it("moves a view out to a side, to a window and back to the centre, without closing it", () => {
  expect(groupOf("a")).toEqual(["a", "b"]);
  move("b", "aside");
  expect(groupOf("b")).toEqual(["b"]);
  move("b", "floating");
  expect(floats("b")).toBe(true);
  move("b", "side");
  expect(floats("b")).toBe(false);
  expect(groupOf("b")).toEqual(["b"]);
  move("b", "main");
  expect(groupOf("a")).toEqual(["a", "b"]);
  expect(removed).toEqual([]);
});

it("a view moved to the end joins the column there; an editor opened later doesn't", () => {
  move("b", "aside");
  open("c");
  expect(groupOf("c")).toEqual(["a", "c"]);
  move("c", "aside");
  expect(groupOf("b")).toEqual(["b", "c"]);
});

it("the choice wins over the type's place, with the type's size and corner for that zone", () => {
  expect(spot("dock-tools")).toMatchObject({ zone: "aside", width: 200 });
  expect(spot("dock-tools", "floating").floating).toEqual({
    width: 180,
    height: 320,
    position: { bottom: 24, left: 24 },
  });
  expect(spot("dock-tools", "main")).toMatchObject({
    zone: "main",
    position: { referencePanel: "a", direction: "within" },
  });
  pageSurfaces.place("dock-tools", "side");
  expect(spot("dock-tools").zone).toBeUndefined(); // the layout's area, its surface's own zone
  expect(spot("dock-tools", "aside")).toMatchObject({ zone: "aside", width: 200 });
});

it("docks the last floating view when nothing is docked", () => {
  for (const id of ["a", "b", "dock-files"]) move(id, "floating");
  move("a", "main");
  expect(floats("a")).toBe(false);
  expect(groupOf("a")).toEqual(["a"]);
  move("b"); // reset: the centre
  expect(groupOf("a")).toEqual(["a", "b"]);
  // alone on the dock, a view stays where it is
  move("b", "floating");
  move("a", "side");
  expect(groupOf("a")).toEqual(["a"]);
  expect(removed).toEqual([]);
});
