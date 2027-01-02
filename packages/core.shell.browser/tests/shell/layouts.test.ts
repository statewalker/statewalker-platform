// A layout per device mode (statewalker/statewalker-root#831, N7; apps/notes' #253): the page keeps
// DockView's arrangement for each mode in this browser, per runtime, and restores it with only
// the surfaces still open.

import { beforeEach, expect, it } from "vitest";
import { choices, deviceMode, layouts, pruneLayout, stackFront } from "../../src/shell/layouts.js";

const leaf = (views: string[], id: string) => ({
  type: "leaf",
  data: { views, activeView: views[0], id },
  size: 100,
});
const saved = {
  grid: {
    root: {
      type: "branch",
      data: [leaf(["explorer"], "1"), leaf(["notes", "editor:a"], "2"), leaf(["properties"], "3")],
      size: 800,
    },
    width: 800,
    height: 600,
    orientation: "HORIZONTAL",
  },
  panels: {
    explorer: { id: "explorer", contentComponent: "surface", params: { surfaceId: "explorer" } },
    notes: { id: "notes", contentComponent: "surface", params: { surfaceId: "notes" } },
    "editor:a": { id: "editor:a", contentComponent: "surface", params: { surfaceId: "editor:a" } },
    properties: {
      id: "properties",
      contentComponent: "surface",
      params: { surfaceId: "properties" },
    },
  },
  activeGroup: "3",
};

beforeEach(() => localStorage.clear());

it("names the device mode: a phone below 768 px, a tablet by its touch screen, else a desktop", () => {
  expect(deviceMode({ narrow: true, coarse: true })).toBe("phone");
  expect(deviceMode({ narrow: false, coarse: true })).toBe("tablet");
  expect(deviceMode({ narrow: false, coarse: false })).toBe("desktop");
});

it("keeps each mode's layout apart, per runtime", () => {
  layouts.save("alice/notes", "desktop", saved);
  layouts.save("alice/notes", "tablet", { other: true });
  expect(layouts.load("alice/notes", "desktop")).toEqual(saved);
  expect(layouts.load("alice/notes", "tablet")).toEqual({ other: true });
  expect(layouts.load("alice/notes", "phone")).toBeUndefined();
  expect(layouts.load("bob/notes", "desktop")).toBeUndefined();
});

it("keeps a right-to-left layout apart, under `…:<mode>:rtl`, so the left-to-right one is untouched", () => {
  localStorage.clear();
  layouts.save("alice/notes", "desktop", saved);
  layouts.save("alice/notes", "desktop", { mirrored: true }, "rtl");
  expect(layouts.load("alice/notes", "desktop")).toEqual(saved);
  expect(layouts.load("alice/notes", "desktop", "ltr")).toEqual(saved);
  expect(layouts.load("alice/notes", "desktop", "rtl")).toEqual({ mirrored: true });
  // the left-to-right key is the one saved before: nothing migrates
  expect(JSON.parse(localStorage.getItem("statewalker.layout:alice/notes:desktop") ?? "")).toEqual(
    saved,
  );
  expect(localStorage.getItem("statewalker.layout:alice/notes:desktop:rtl")).toBe(
    '{"mirrored":true}',
  );
});

it("keeps an application's places apart, the first one as the page was before there were any", () => {
  layouts.save("alice/notes", "desktop", saved);
  expect(layouts.load("alice/notes", "desktop", "ltr", true)).toEqual(saved);
  layouts.save("alice/notes", "desktop", { place: true }, "ltr", true);
  expect(layouts.load("alice/notes", "desktop", "ltr", true)).toEqual({ place: true });
  expect(layouts.load("alice/notes", "desktop", "ltr", false)).toEqual(saved);
});

it("restores only the surfaces still open, dropping the groups left empty", () => {
  const pruned = pruneLayout(saved, ["explorer", "notes"]) as typeof saved;
  expect(Object.keys(pruned.panels)).toEqual(["explorer", "notes"]);
  const groups = pruned.grid.root.data as { data: { views: string[]; activeView: string } }[];
  expect(groups.map((g) => g.data.views)).toEqual([["explorer"], ["notes"]]);
  expect(groups[1]?.data.activeView).toBe("notes");
  // the active group went with its views
  expect(pruned.activeGroup).toBeUndefined();
  expect(pruneLayout(saved, ["somewhere-else"])).toBeUndefined();
});

it("restores the floating windows with only the surfaces still open (statewalker/statewalker-root#1058)", () => {
  const position = { top: 10, left: 20, width: 300, height: 200 };
  const floatingGroups = [
    { data: { views: ["tools"], activeView: "tools", id: "4" }, position },
    { data: { views: ["gone", "jobs"], activeView: "gone", id: "5" }, position },
    // two groups docked together in one window
    {
      grid: {
        root: { type: "branch", data: [leaf(["gone"], "6"), leaf(["colour"], "7")], size: 0 },
        width: 0,
        height: 0,
        orientation: "HORIZONTAL",
      },
      position,
    },
  ];
  const names = ["explorer", "tools", "jobs", "colour", "gone"];
  const panels = Object.fromEntries(names.map((id) => [id, { id }]));
  const layout = { ...saved, panels, floatingGroups, activeGroup: "4" };

  const pruned = pruneLayout(layout, ["explorer", "jobs", "colour"]);
  expect(pruned.floatingGroups).toEqual([
    { data: { views: ["jobs"], activeView: "jobs", id: "5" }, position },
    {
      ...floatingGroups[2],
      grid: {
        ...floatingGroups[2]?.grid,
        root: { type: "branch", data: [leaf(["colour"], "7")], size: 0 },
      },
    },
  ]);
  expect(Object.keys(pruned.panels)).toEqual(["explorer", "jobs", "colour"]);
  expect(pruned.activeGroup).toBeUndefined();

  // every open view floats: the windows come back over an empty grid
  const alone = pruneLayout(layout, ["tools"]);
  expect(alone.grid.root).toEqual({ type: "branch", data: [], size: 800 });
  expect(alone.floatingGroups).toEqual([floatingGroups[0]]);
  expect(alone.activeGroup).toBe("4");
  // no window left: no floating groups at all
  expect(pruneLayout(layout, ["explorer"])).not.toHaveProperty("floatingGroups");
});

it("the phone's first surfaces bring back the tab saved in front, not the last one (gate of #294)", () => {
  const ids = ["explorer", "notes", "editor:a"];
  const first = { ids, seen: [], active: "explorer", home: "explorer" };
  expect(stackFront({ ...first, saved: "notes" })).toBe("notes");
  // nothing saved, or saved and gone: the last one opened, as before
  expect(stackFront({ ...first })).toBe("editor:a");
  expect(stackFront({ ...first, saved: "closed" })).toBe("editor:a");
  // later: a surface opened comes to the front; one closed in front gives way to home
  expect(stackFront({ ids: [...ids, "x"], seen: ids, active: "notes", home: "explorer" })).toBe(
    "x",
  );
  expect(stackFront({ ids: ["explorer"], seen: ids, active: "notes", home: "explorer" })).toBe(
    "explorer",
  );
  expect(stackFront({ ids, seen: ids, active: "notes", home: "explorer" })).toBe("notes");
});

it("the phone's first surfaces bring the layout's first view to the front (statewalker-platform#342)", () => {
  // the assistant's layout: [chat, todos, tally]; nothing saved
  const ids = ["chat", "todos", "tally"];
  const first = { ids, seen: [], active: "", home: "", layout: ids };
  expect(stackFront(first)).toBe("chat");
  // a tab saved in front still wins
  expect(stackFront({ ...first, saved: "tally" })).toBe("tally");
  // a view opened outside the layout (a Guest's Invite) comes in front of the layout's
  expect(stackFront({ ...first, ids: [...ids, "guest"] })).toBe("guest");
  // the layout's first view not open (its fragment not run): its next one
  expect(stackFront({ ...first, ids: ["todos", "tally"] })).toBe("todos");
  // with a home: the layout's first view, home or not
  expect(
    stackFront({
      ids: ["explorer", "wiki"],
      seen: [],
      active: "explorer",
      home: "explorer",
      layout: ["explorer", "wiki"],
    }),
  ).toBe("explorer");
  // later changes are as before: a surface opened comes to the front
  expect(stackFront({ ...first, ids: [...ids, "x"], seen: ids, active: "chat" })).toBe("x");
});

it("remembers where the person moved a type's views, per runtime and mode (statewalker/statewalker-root#1060)", () => {
  expect(choices.load("alice/notes", "desktop")).toEqual({});
  choices.save("alice/notes", "desktop", "system.jobs/jobs", "floating");
  choices.save("alice/notes", "desktop", "org.example/list", "side");
  expect(choices.load("alice/notes", "desktop")).toEqual({
    "system.jobs/jobs": "floating",
    "org.example/list": "side",
  });
  expect(choices.load("alice/notes", "tablet")).toEqual({});
  choices.save("alice/notes", "desktop", "org.example/list", undefined);
  expect(choices.load("alice/notes", "desktop")).toEqual({ "system.jobs/jobs": "floating" });
  // a zone this page doesn't know, and a value that isn't JSON, are no choice
  localStorage.setItem("statewalker.places:bob/notes:desktop", '{"a":"moon","b":"aside"}');
  expect(choices.load("bob/notes", "desktop")).toEqual({ b: "aside" });
  localStorage.setItem("statewalker.places:bob/notes:desktop", "{");
  expect(choices.load("bob/notes", "desktop")).toEqual({});
});

it("a view that shows an embedded page stays put, also from a layout saved before it said so", () => {
  const pruned = pruneLayout(saved, ["explorer", "notes"], (id) => id === "notes");
  expect(pruned.panels.notes.renderer).toBe("always");
  expect(pruned.panels.explorer).toEqual(saved.panels.explorer);
});

it("a view that opens behind takes no phone's front, unless it was there", () => {
  const behind = (id: string) => id === "outline";
  const given = { active: "", home: "explorer", layout: ["explorer"], behind };
  const ids = ["explorer", "outline"];
  expect(stackFront({ ...given, ids, seen: [] })).toBe("explorer");
  expect(stackFront({ ...given, ids, seen: [], saved: "outline" })).toBe("outline");
  expect(stackFront({ ...given, ids, seen: ["explorer"], active: "explorer" })).toBe("explorer");
});
