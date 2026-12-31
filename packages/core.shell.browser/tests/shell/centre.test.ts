// The centre of a real DockView (centre.ts): there while nothing is open in it, behind the documents
// else, and the icon bar's list of what is around it (rail.tsx).

import { createDockview, type DockviewApi } from "dockview-react";
import { beforeEach, expect, it } from "vitest";
import { keepCentre } from "../../src/shell/centre.js";
import { spotFor } from "../../src/shell/dock.js";
import { pruneLayout } from "../../src/shell/layouts.js";
import { CENTRE } from "../../src/shell/panel.js";
import { railViews } from "../../src/shell/rail.js";
import { type Side, Sides } from "../../src/shell/sides.js";
import { pageSurfaces } from "../../src/shell/surfaces.js";

// jsdom has none; the dock is laid out by hand
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

pageSurfaces.add({ match: "files", zone: "side" });
pageSurfaces.add({ match: "search", zone: "side" });
pageSurfaces.add({ match: "preview", zone: "aside" });
pageSurfaces.add({ match: "problems", zone: "below" });
pageSurfaces.add({ match: "steps", group: { id: "debug", direction: "end" } });

let api: DockviewApi;
const client = { model: () => undefined } as never;
const open = (id: string) => {
  const { position, zone } = spotFor(api, client, "ltr", [], id);
  return api.addPanel({
    id,
    component: "view",
    params: { surfaceId: id, ...(zone ? { zone } : {}) },
    ...(position ? { position } : {}),
  });
};
const groups = () => api.groups.map((g) => g.panels.map((p) => p.id));
const at = () => undefined as Side | undefined;

beforeEach(() => {
  const element = document.createElement("div");
  document.body.append(element);
  api = createDockview(element, {
    createComponent: () => ({ element: document.createElement("div"), init() {} }),
    createTabComponent: () => ({ element: document.createElement("div"), init() {} }),
  });
  api.layout(1200, 800);
  keepCentre(api, "ltr");
});

it("documents open in its place, and it shows again once they are closed", () => {
  open("files");
  open("preview");
  open("problems");
  const width = api.getPanel(CENTRE)?.group.api.width;
  open("editor:a");
  open("editor:b");
  keepCentre(api, "ltr");
  expect(groups()).toEqual([
    [CENTRE, "editor:a", "editor:b"],
    ["files"],
    ["preview"],
    ["problems"],
  ]);
  for (const id of ["editor:a", "editor:b"]) api.getPanel(id)?.api.close();
  expect(api.getPanel(CENTRE)?.api.isVisible).toBe(true);
  expect(api.getPanel(CENTRE)?.group.api.width).toBe(width);
});

it("it is one, where a document is: not alone beside another group, nor in a window", () => {
  open("editor:a");
  open("editor:b");
  // both dragged out to a group of their own
  api.getPanel("editor:b")?.api.moveTo({ group: api.addGroup({ direction: "right" }) });
  api.getPanel("editor:a")?.api.moveTo({ group: api.getPanel("editor:b")?.group as never });
  keepCentre(api, "ltr");
  expect(groups()).toEqual([["editor:b", "editor:a", CENTRE]]);
  expect(api.getPanel("editor:a")?.api.isVisible).toBe(true);
  // the whole group taken out as a window
  api.addFloatingGroup(api.getPanel(CENTRE)?.group as never);
  keepCentre(api, "ltr");
  expect(api.getPanel(CENTRE)?.group.api.location.type).toBe("grid");
});

it("it comes back between the columns of an arrangement without it", () => {
  open("files");
  open("preview");
  api.getPanel(CENTRE)?.api.close();
  keepCentre(api, "ltr");
  const left = (id: string) => api.toJSON() && api.groups.indexOf(api.getPanel(id)?.group as never);
  expect(api.getPanel(CENTRE)?.params).toMatchObject({ zone: "main" });
  expect(left(CENTRE)).toBeGreaterThanOrEqual(0);
  expect(open("editor:a").group).toBe(api.getPanel(CENTRE)?.group);
});

it("a group's first view takes the empty centre", () => {
  open("files");
  expect(open("steps").group).toBe(api.getPanel(CENTRE)?.group);
});

it("the bar lists what is around it, by side, and what is on show", () => {
  open("problems");
  open("preview");
  open("files");
  open("search");
  open("editor:a");
  expect(railViews(api, { at })).toEqual([
    { id: "files", side: "start", shown: false },
    { id: "search", side: "start", shown: true },
    { id: "preview", side: "end", shown: true },
    { id: "problems", side: "below", shown: true },
  ]);
});

it("an arrangement without a document comes back with its columns as wide as they were", () => {
  open("files").group.api.setSize({ width: 320 });
  open("preview").group.api.setSize({ width: 300 });
  const widths = () => ["files", CENTRE, "preview"].map((id) => api.getPanel(id)?.group.api.width);
  const before = widths();
  const kept = pruneLayout(api.toJSON(), ["files", "preview", CENTRE]);
  api.clear();
  api.fromJSON(kept);
  keepCentre(api, "ltr");
  expect(widths()).toEqual(before);
});

it("a view that starts folded away is not the one worked in, nor once it comes back so", () => {
  const sides = new Sides();
  const off = sides.connect(api, "ltr", (g) => g.panels.some((p) => p.id === CENTRE));
  open("editor:a");
  const { group } = open("preview");
  expect(api.activePanel?.id).toBe("preview");
  sides.foldNew("end", group, 460);
  expect(api.activePanel?.id).toBe("editor:a");
  // as kept with it in front
  group.api.setVisible(true);
  api.getPanel("preview")?.api.setActive();
  group.api.setVisible(false);
  sides.restore({ end: { [group.id]: 460 } });
  expect(api.activePanel?.id).toBe("editor:a");
  off();
});
