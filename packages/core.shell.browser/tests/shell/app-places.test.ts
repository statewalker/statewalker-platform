// The places an application groups its views into (app-places.ts).

import { beforeEach, expect, it } from "vitest";
import { AppPlaces, type LeftPlace } from "../../src/shell/app-places.js";

const PLACES = [
  { id: "files", title: "Files", icon: "files", views: ["x/explorer", "x/history"] },
  { id: "build", title: "Build", icon: "hammer", views: ["x/preview", "x/explorer"] },
  { id: "notes", title: "Notes", icon: "notebook", views: ["x/notes"] },
];
const opened = (runtime = "alice/a") => {
  const places = new AppPlaces();
  places.start(PLACES, runtime);
  return places;
};
beforeEach(() => localStorage.clear());

it("without places every view is there", () => {
  const places = new AppPlaces();
  places.start(undefined, "alice/a");
  expect([places.on, places.has("any", undefined), places.front()]).toEqual([
    false,
    true,
    undefined,
  ]);
  places.settle([{ id: "any", by: undefined }]);
  expect(localStorage.length).toBe(0);
});

it("a view is in every place that names the command it was opened by", () => {
  const places = opened();
  expect(places.front()?.id).toBe("files");
  expect(places.of("explorer", "x/explorer")).toEqual(["files", "build"]);
  expect([places.has("explorer", "x/explorer"), places.has("notes", "x/notes")]).toEqual([
    true,
    false,
  ]);
  places.enter("build");
  expect(places.has("explorer", "x/explorer")).toBe(true);
  places.enter("no such place");
  expect(places.front()?.id).toBe("build");
});

it("where a view opens is the place's to say, else the first's that names it", () => {
  const places = new AppPlaces();
  const side = { zone: "side" } as const;
  const views = [{ command: "x/notes", place: side }, "x/todos"];
  places.start([...PLACES, { id: "last", title: "Last", icon: "x", views }], "alice/a");
  expect(places.wishes("x/notes")).toEqual([side]);
  expect([places.wishes("x/todos"), places.wishes(undefined)]).toEqual([[], []]);
  expect(places.commands(places.list().at(-1))).toEqual(["x/notes", "x/todos"]);
});

it("one that no place names stays in the place it came to, until it closes", () => {
  const places = opened();
  places.enter("notes");
  places.settle([{ id: "odd", by: undefined }]);
  places.enter("files");
  places.settle([{ id: "odd", by: undefined }]);
  expect([places.has("odd", undefined), places.of("odd", undefined)]).toEqual([false, ["notes"]]);
  places.settle([]);
  places.settle([{ id: "odd", by: undefined }]);
  expect(places.has("odd", undefined)).toBe(true);
});

it("the place in front and how each was left come back, per runtime and device", () => {
  const places = opened();
  const left: LeftPlace = {
    views: [{ id: "explorer", zone: "side" }],
    front: ["explorer"],
    sizes: { start: 300 },
    folded: ["below"],
    document: "tab:1",
  };
  places.leaving = () => places.leave("desktop", left);
  places.enter("notes");
  const again = opened();
  expect(again.front()?.id).toBe("notes");
  expect(again.left("desktop")).toBeUndefined();
  again.enter("files");
  expect(again.left("desktop")).toEqual(left);
  expect(again.left("tablet")).toBeUndefined();
  expect(opened("alice/b").front()?.id).toBe("files");
});

it("what was kept is read as far as it makes sense", () => {
  localStorage.setItem(
    "statewalker.app-places:alice/a",
    JSON.stringify({
      front: "gone",
      homes: { a: "notes", b: "gone", c: 3 },
      left: {
        "desktop:files": {
          views: [{ id: "x", zone: "side" }, { id: "y", zone: "moon" }, 4],
          sizes: { start: "wide", end: 200 },
          folded: ["end", "moon"],
        },
        "desktop:notes": 4,
      },
    }),
  );
  const places = opened();
  expect(places.front()?.id).toBe("files");
  expect(places.of("a", undefined)).toEqual(["notes"]);
  expect(places.of("b", undefined)).toEqual(["files"]);
  expect(places.left("desktop")).toEqual({
    views: [{ id: "x", zone: "side" }],
    front: [],
    sizes: { end: 200 },
    folded: ["end"],
  });
  localStorage.setItem("statewalker.app-places:alice/a", "no JSON");
  expect(opened().front()?.id).toBe("files");
});
