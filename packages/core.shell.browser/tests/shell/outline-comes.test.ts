// When the Outline comes forward by itself (outline-comes.ts), on a real DockView: beside the file
// just opened, without the keys, and not over what the person uses nor after they put it away.

import type { DocumentOutline } from "@statewalker/core.sdk/client";
import { createDockview, type DockviewApi } from "dockview-react";
import { beforeEach, expect, it, vi } from "vitest";
import { OutlineComes } from "../../src/shell/outline-comes.js";
import { Outlines } from "../../src/shell/outlines.js";
import type { Side } from "../../src/shell/sides.js";

// jsdom has none; the dock is laid out by hand
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const OUTLINE = "outline-ada";
const outline = (more: Partial<DocumentOutline> = {}): DocumentOutline => ({
  entries: [{ id: "/a", label: "Plan" }],
  go: () => {},
  ...more,
});

let api: DockviewApi;
let outlines: Outlines;
let comes: OutlineComes;
let folded: Side | undefined;
let mayOpen = true;
const open = vi.fn();
const unfold = vi.fn();

const add = (id: string, zone: string, beside?: string, inactive = false) =>
  api.addPanel({
    id,
    component: "view",
    params: { surfaceId: id, zone },
    inactive,
    ...(beside ? { position: { referencePanel: beside } } : { position: { direction: "right" } }),
  });
/** The view in front beside the document. */
const beside = () => api.getPanel("preview")?.group.activePanel?.id;
const settle = () => new Promise((r) => setTimeout(r));
/** A file is opened in the tab `id`, and its editor tells `told`. */
async function openFile(id: string, told: DocumentOutline | undefined = outline()) {
  if (!api.getPanel(id)) add(id, "main", "first");
  comes.opened(id, false);
  outlines.inFront(id, true);
  outlines.publish(id, {}, told);
  await settle();
}

beforeEach(() => {
  localStorage.clear();
  open.mockClear();
  unfold.mockClear();
  folded = undefined;
  mayOpen = true;
  const element = document.createElement("div");
  document.body.append(element);
  api = createDockview(element, {
    createComponent: () => ({ element: document.createElement("div"), init() {} }),
    createTabComponent: () => ({ element: document.createElement("div"), init() {} }),
  });
  api.layout(1800, 800);
  add("first", "main");
  add("preview", "aside");
  api.getPanel("first")?.api.setActive();
  outlines = new Outlines();
  comes = new OutlineComes();
  comes.connect({
    api,
    outlines,
    sides: {
      at: (group) => (api.getPanel("preview")?.group.id === group ? "end" : undefined),
      isFolded: (side) => side === folded,
      folded: () => ({}),
      unfold,
    },
    runtime: "ada/files",
    mayOpen: () => mayOpen,
    open,
  });
});

it("comes to the front of its side, and the file stays the view worked in", async () => {
  add(OUTLINE, "aside", "preview", true);
  expect(beside()).toBe("preview");
  await openFile("tab-1");
  expect(beside()).toBe(OUTLINE);
  expect(api.activePanel?.id).toBe("tab-1");
});

it("opens when it is not there yet, in front of what its side shows", async () => {
  await openFile("tab-1");
  expect(open).toHaveBeenCalledOnce();
  expect(comes.behind(OUTLINE)).toBe(true);
  expect(comes.behind("preview")).toBe(false);
  expect(comes.waits(OUTLINE)).toBe(false);
  comes.arrived(add(OUTLINE, "aside", "preview", true));
  expect(beside()).toBe(OUTLINE);
  expect(api.activePanel?.id).toBe("tab-1");
});

it("stays behind when another page of the person's opened it, and not once they ask for it", () => {
  expect(comes.behind(OUTLINE)).toBe(true);
  expect(comes.waits(OUTLINE)).toBe(true);
  expect(comes.waits("preview")).toBe(false);
  const panel = add(OUTLINE, "aside", "preview", true);
  comes.arrived(panel);
  expect(beside()).toBe("preview");
  panel.api.close();
  comes.shown(OUTLINE);
  expect(comes.behind(OUTLINE)).toBe(false);
});

it("waits for a file that is still read, and comes for its pages alone too", async () => {
  add(OUTLINE, "aside", "preview", true);
  await openFile("tab-1", outline({ entries: [] }));
  expect(beside()).toBe("preview");
  const pages = {
    title: "Pages",
    item: "Page",
    sizes: [{ width: 1, height: 1 }],
    draw: () => () => {},
    go: () => {},
  };
  outlines.publish("tab-1", {}, outline({ entries: [], pages }));
  await settle();
  expect(beside()).toBe(OUTLINE);
});

it("doesn't come for a file without an outline, nor for the one its tab showed before", async () => {
  add(OUTLINE, "aside", "preview", true);
  add("tab-1", "main", "first");
  const before = {};
  outlines.inFront("tab-1", true);
  outlines.publish("tab-1", before, outline());
  comes.opened("tab-1", true);
  await settle();
  expect(beside()).toBe("preview");
  outlines.publish("tab-1", before, outline({ active: "/a" }));
  await settle();
  expect(beside()).toBe("preview");
  outlines.publish("tab-1", {}, outline());
  await settle();
  expect(beside()).toBe(OUTLINE);
});

it("doesn't cover the view of its side that the person uses", async () => {
  add(OUTLINE, "aside", "preview", true);
  comes.use("preview");
  await openFile("tab-1");
  expect(beside()).toBe("preview");
  // back at the outline, then something else came by itself
  api.getPanel(OUTLINE)?.api.setActive();
  comes.use(OUTLINE);
  api.getPanel("preview")?.api.setActive();
  await openFile("tab-2");
  expect(beside()).toBe(OUTLINE);
  // chosen in a menu, and on its way still
  comes.use("links");
  add("links", "aside", "preview");
  await openFile("tab-3");
  expect(beside()).toBe("links");
});

it("stays closed once the person closed it, until they show it", async () => {
  const panel = add(OUTLINE, "aside", "preview", true);
  comes.closed(panel);
  panel.api.close();
  await openFile("tab-1");
  expect(open).not.toHaveBeenCalled();
  comes.shown(OUTLINE);
  await openFile("tab-2");
  expect(open).toHaveBeenCalledOnce();
});

it("unfolds a side the application folded, not one the person did", async () => {
  add(OUTLINE, "aside", "preview", true);
  folded = "end";
  await openFile("tab-1");
  expect(unfold).toHaveBeenCalledWith("end");
  unfold.mockClear();
  comes.folds("start");
  await openFile("tab-2");
  expect(unfold).toHaveBeenCalledOnce();
  unfold.mockClear();
  comes.folds("end");
  await openFile("tab-3");
  expect(unfold).not.toHaveBeenCalled();
});

it("is wanted again once the person shows its side with it in front", async () => {
  add(OUTLINE, "aside", "preview");
  comes.folds("end");
  comes.unfolds("end");
  folded = "end";
  await openFile("plan");
  expect(unfold).toHaveBeenCalledWith("end");
});

it("doesn't open where it may not, or where the document would be too narrow", async () => {
  mayOpen = false;
  await openFile("tab-1");
  mayOpen = true;
  api.layout(900, 800);
  await openFile("tab-2");
  expect(open).not.toHaveBeenCalled();
});

it("leaves an outline among the documents where it is", async () => {
  add(OUTLINE, "main", "first", true);
  await openFile("tab-1");
  expect(api.getPanel(OUTLINE)?.api.isVisible).toBe(false);
  expect(api.getPanel("tab-1")?.api.isVisible).toBe(true);
});
