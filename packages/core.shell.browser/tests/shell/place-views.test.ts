// What a place of the application shows (place-views.ts): its views among the open ones, its buttons
// in the bar, its entries in the View menu.

import { beforeEach, expect, it, vi } from "vitest";
import {
  appPlaces,
  inLocale,
  menuOfPlaces,
  PERSPECTIVE_GROUP,
} from "../../src/shell/app-places.js";
import { stoodCentred } from "../../src/shell/dock.js";
import {
  bringsFirst,
  Centred,
  type OpenView,
  placeButtons,
  shownHere,
  sizeLeft,
  sizeSides,
} from "../../src/shell/place-views.js";

const PLACES = [
  { id: "files", title: { en: "Files", fr: "Fichiers" }, icon: "files", views: ["x/explorer"] },
  {
    id: "build",
    title: "Build",
    icon: "hammer",
    views: ["x/preview", { title: "Scripts", icon: "braces", tabs: ["x/scripts", "x/data"] }],
  },
];
beforeEach(() => {
  localStorage.clear();
  appPlaces.start({ places: PLACES }, "alice/a");
});

it("a place shows its own views, and what the centre holds that no place names", () => {
  const surfaces: Record<string, object> = {
    explorer: { by: "x/explorer", zone: "side" },
    preview: { by: "x/preview", zone: "aside" },
    chat: { zone: "main" },
    odd: { zone: "aside" },
  };
  const client = { model: (id: string) => ({ surface: surfaces[id] }) } as never;
  const ids = Object.keys(surfaces);
  appPlaces.settle([{ id: "odd", by: undefined }]);
  const centred = (id: string) => id === "chat";
  expect(shownHere(ids, client, centred)).toEqual(["explorer", "chat", "odd"]);
  appPlaces.enter("build");
  expect(shownHere(ids, client, centred)).toEqual(["preview", "chat"]);
  appPlaces.start();
  expect(shownHere(ids, client, centred)).toEqual(ids);
});

it.each([
  ["drawn at a side", () => undefined, 1],
  ["moved to a side by the person", () => "aside" as const, 0],
])("a view of another place, %s, is not drawn and closed without end", (_, chosen, drawn) => {
  const client = { model: () => ({ surface: { zone: "main" } }) } as never;
  appPlaces.settle([{ id: "chat", by: undefined }]);
  appPlaces.enter("build");
  const centred = new Centred();
  // the dock: it draws what is shown, at the side, and closes the others
  let [here, added] = [false, 0];
  for (let render = 0; render < 10; render++) {
    centred.keep(["chat"]);
    const shown = shownHere(["chat"], client, (id) =>
      centred.of(id, here ? false : undefined, chosen),
    ).includes("chat");
    if (shown && !here) added++;
    here = shown;
  }
  expect([here, added]).toEqual([false, drawn]);
  // in its own place it is there; closed and opened again, nothing is known of it
  appPlaces.enter("files");
  expect(shownHere(["chat"], client, () => false)).toEqual(["chat"]);
  centred.keep([]);
  expect(centred.of("chat", undefined, () => undefined)).toBeUndefined();
});

it("loaded again, a view of the centre is there, wherever the last one of its type was moved", () => {
  const chosen = () => "aside" as const;
  const panel = (id: string, zone?: string) => ({ id, params: { surfaceId: id, zone } });
  const centred = new Centred(
    stoodCentred({
      panels: { middle: panel("middle"), side: panel("side", "aside"), own: panel("own", "aside") },
      floatingGroups: [{ data: { views: ["own"] } }],
    }),
  );
  const of = (id: string) => centred.of(id, undefined, chosen);
  expect(["middle", "side", "own", "new"].map(of)).toEqual([true, false, true, false]);
  // what it does now counts
  centred.of("middle", false, chosen);
  expect(of("middle")).toBe(false);
  expect(stoodCentred(undefined)("middle")).toBeUndefined();
});

it("the bar has a button for each view of the place, open or not, and one for its tabs", () => {
  appPlaces.enter("build");
  const button = (id: string, pressed = false) => ({
    id,
    title: id,
    icon: "x",
    pressed,
    onClick: vi.fn(),
  });
  const openAll = vi.fn();
  const buttons = (open: OpenView[], recent: string[] = []) =>
    placeButtons(open, (command) => button(command), openAll, "en", recent);
  const closed = buttons([{ by: undefined, button: button("odd") }]);
  expect(closed.map((b) => b.title)).toEqual(["x/preview", "Scripts", "odd"]);
  // one of another perspective, asked for in this place
  expect(buttons([{ by: "x/git", button: button("git") }]).at(-1)?.id).toBe("git");
  closed[1]?.onClick();
  expect(openAll).toHaveBeenCalledWith(["x/scripts", "x/data"]);

  // open behind another view: the one shown last comes back
  const [scripts, data] = [button("scripts"), button("data")];
  const open = [
    { by: "x/scripts", button: scripts },
    { by: "x/data", button: data },
  ];
  const tabs = buttons(open, ["data", "scripts"])[1];
  expect(tabs?.pressed).toBe(false);
  tabs?.onClick();
  expect([data.onClick.mock.calls.length, scripts.onClick.mock.calls.length]).toEqual([1, 0]);
  const front = { by: "x/scripts", button: button("scripts", true) };
  expect(buttons([front, { by: "x/data", button: data }])[1]?.pressed).toBe(true);
  expect(openAll).toHaveBeenCalledTimes(1);
});

it("the View menu has a submenu for each place, one in it for its tabs; the rest stays", () => {
  const menu = {
    id: "view",
    groups: [
      { id: "share", title: "Sharing", takes: ["sharing"] },
      { id: "appearance", title: "Appearance" },
    ],
    items: [
      { command: "x/team", title: "Team", group: "share" },
      { command: "x/data", title: "Data" },
      { command: "x/explorer", title: "Explorer" },
      { command: "x/theme", title: "Theme", group: "appearance" },
    ],
  };
  const titles = { others: "Autres", perspective: "Perspective" };
  const { groups, items } = menuOfPlaces(menu, PLACES, "fr", titles);
  expect(groups).toEqual([
    { id: "places" },
    { id: PERSPECTIVE_GROUP, title: "Perspective", icon: "layout-grid", submenu: true },
    { id: "places.files", title: "Fichiers", icon: "files", submenu: true },
    { id: "places.build", title: "Build", icon: "hammer", submenu: true },
    { id: "places.build.1", title: "Scripts", icon: "braces", submenu: true },
    { id: "places.others", title: "Autres", icon: "blocks", submenu: true },
    { id: "places.others.share", title: "Sharing" },
    ...menu.groups,
  ]);
  expect(items.map((i: { group?: string }) => i.group)).toEqual([
    "places.others.share",
    "places.build.1",
    "places.files",
    "appearance",
  ]);
  expect(menuOfPlaces(menu, [], "fr", titles)).toBe(menu);
});

it("a title is in the page's language, else in English; a side has the size it was left with", () => {
  expect(["fr-CA", "de"].map((l) => inLocale(PLACES[0]?.title, l))).toEqual(["Fichiers", "Files"]);
  const left = { views: [], front: [], sizes: { start: 300, below: 120 }, folded: [] };
  expect(["side", "below", "aside", undefined].map((z) => sizeLeft(left, z as never))).toEqual([
    { width: 300 },
    { height: 120 },
    {},
    {},
  ]);
});

// The Outline stays from Files to Build: the Preview beside it came back in its narrow column
// (statewalker-platform#1238).
it("the sides have the sizes they were left with, whatever stayed there from the place before", () => {
  const sized: [string, object][] = [];
  const group = (id: string) => ({
    id,
    api: { location: { type: "grid" }, setSize: (size: object) => sized.push([id, size]) },
    panels: [{ id, params: { zone: id } }],
  });
  const api = { groups: ["main", "aside", "side"].map(group) } as never;
  const left = { views: [], front: [], sizes: { start: 300, end: 460, below: 90 }, folded: [] };
  sizeSides(api, left, "ltr");
  expect(sized).toEqual([
    ["side", { width: 300 }],
    ["aside", { width: 460 }],
  ]);
  sizeSides(api, undefined, "ltr");
  expect(sized).toHaveLength(2);
});

// With Search open over the files, the icon of Files did nothing (statewalker-platform#1145).
it("brings a place's first view when its icon is used again, else the place as it was left", () => {
  expect(bringsFirst({ again: true, has: true, left: true })).toBe(true);
  expect(bringsFirst({ again: false, has: true, left: true })).toBe(false);
  expect(bringsFirst({ again: false, has: false, left: true })).toBe(true);
  expect(bringsFirst({ again: false, has: true, left: false })).toBe(true);
});
