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
  places.start({ places: PLACES }, runtime);
  return places;
};
beforeEach(() => localStorage.clear());

it("without places every view is there", () => {
  const places = new AppPlaces();
  places.start({}, "alice/a");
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
  const last = { id: "last", title: "Last", icon: "x", views };
  places.start({ places: [...PLACES, last] }, "alice/a");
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

const WORK = { id: "app", title: "Work", icon: "x", places: PLACES };
const HOME = {
  id: "home",
  title: "Home",
  icon: "house",
  places: [
    { id: "papers", title: "Papers", icon: "files", views: ["x/explorer"] },
    { id: "notes", title: "Notes", icon: "notebook", views: ["x/notes"] },
  ],
};
const several = (perspectives = [WORK, HOME], runtime = "alice/a") => {
  const places = new AppPlaces();
  places.start({ places: PLACES, perspectives }, runtime);
  return places;
};

it("one perspective is none to choose from", () => {
  expect(several([WORK]).perspectives()).toEqual([]);
  expect(several([WORK]).list()).toEqual(PLACES);
});

it("each perspective comes back as it was left; the first keeps what there was before", () => {
  opened().enter("build");
  const places = several();
  expect([places.perspective()?.id, places.front()?.id]).toEqual(["app", "build"]);
  const left: LeftPlace = { views: [], front: ["git"], sizes: {}, folded: [] };
  places.leaving = () => places.leave("desktop", left);
  const version = places.version();
  expect(places.choose("home", [])).toBe(true);
  expect(places.version()).toBeGreaterThan(version);
  expect([places.front()?.id, places.left("desktop")]).toEqual(["papers", undefined]);
  places.enter("notes");
  expect(places.choose("gone", [])).toBe(false);
  places.choose("app", []);
  expect([places.front()?.id, places.left("desktop")]).toEqual(["build", left]);
  places.choose("home", []);
  expect(places.front()?.id).toBe("notes");
  expect([several().perspective()?.id, several().front()?.id]).toEqual(["home", "notes"]);
  expect(several([WORK, HOME], "alice/b").perspective()?.id).toBe("app");
});

it("a view open before has no place where none names it; asked for, or opened then, it has", () => {
  const places = several();
  const git = { id: "git", by: "x/preview" };
  places.settle([git, { id: "explorer", by: "x/explorer" }]);
  places.choose("home", ["git", "explorer", "late"]);
  expect([places.of("git", git.by), places.has("explorer", "x/explorer")]).toEqual([[], true]);
  places.settle([git], ["git", "late"]);
  // its data came later
  places.settle([git, { id: "late", by: "x/history" }]);
  expect(places.of("late", "x/history")).toEqual([]);
  expect(places.of("new", "x/history")).toEqual(["papers"]);
  // loaded again it stays away
  const again = several();
  again.settle([git]);
  expect(again.of("git", git.by)).toEqual([]);
  again.take("git");
  expect(again.of("git", git.by)).toEqual(["papers"]);
  // closed and opened again
  again.settle([{ id: "late", by: "x/history" }]);
  again.settle([]);
  expect(again.of("late", "x/history")).toEqual(["papers"]);
});

it("what was chosen on another page is followed until the person chooses here", () => {
  const places = several();
  expect(places.follow("home", [])).toBe(true);
  places.choose("app", []);
  expect(places.follow("home", [])).toBe(false);
  expect(places.perspective()?.id).toBe("app");
  const same = several();
  same.choose("app", []);
  expect(same.follow("home", [])).toBe(false);
});

it("an install brings a perspective; its removal shows the first one", () => {
  const places = opened();
  places.enter("build");
  places.settle([{ id: "git", by: undefined }]);
  const version = places.version();
  places.update({ places: PLACES });
  expect(places.version()).toBe(version);
  places.update({ places: PLACES, perspectives: [WORK, HOME] });
  expect([places.perspectives().length, places.front()?.id]).toEqual([2, "build"]);
  places.choose("home", []);
  places.update({ places: PLACES });
  expect([places.perspective(), places.front()?.id, places.list()]).toEqual([
    undefined,
    "build",
    PLACES,
  ]);
});

it("reset, a perspective is as its application made it", () => {
  const places = several();
  places.choose("home", []);
  places.enter("notes");
  places.leave("desktop", { views: [], front: [], sizes: { start: 1 }, folded: [] });
  places.reset();
  expect([places.perspective()?.id, places.front()?.id]).toEqual(["home", "papers"]);
  places.enter("notes");
  expect(places.left("desktop")).toBeUndefined();
});

const mine = (id: string, places: typeof PLACES, more: object = {}) => ({
  id,
  title: id,
  icon: "folder",
  places,
  mine: true,
  shared: false,
  without: [],
  ...more,
});

it("a person's views stand where they put them, also after the application changed", () => {
  const places = opened();
  const perspectives = [{ id: "app", title: "App", icon: "x", places: PLACES }];
  places.update({ places: PLACES, perspectives });
  expect(places.placesFor("x/notes").map(({ place, has }) => [place.id, has])).toEqual([
    ["files", false],
    ["build", false],
    ["notes", true],
  ]);
  expect(places.toggled("x/notes", "files")).toEqual({ "x/notes": ["files", "notes"] });
  expect([places.moved(), places.perspectives()]).toEqual([false, []]);
  places.own({ perspectives: [], placed: { app: { "x/notes": ["files"], "x/preview": [] } } });
  // a place without views goes, and is there to put one in
  expect(places.list().map((p) => [p.id, p.views])).toEqual([
    ["files", ["x/explorer", "x/history", "x/notes"]],
    ["build", ["x/explorer"]],
  ]);
  expect(places.placesFor("x/notes").map(({ has }) => has)).toEqual([true, false, false]);
  expect([places.moved(), places.without()]).toEqual([true, ["x/notes", "x/preview"]]);
  const more = PLACES.map((p) => ({ ...p, views: [...p.views, `x/more-${p.id}`] }));
  places.update({ places: more, perspectives: [{ ...perspectives[0], places: more } as never] });
  expect(places.commands()).toEqual(["x/explorer", "x/history", "x/more-files", "x/notes"]);
  // as this browser knew it, before the runtime says so
  expect(opened().perspectives()).toEqual([]);
});

it("one that the person saves comes to the front as it stood; one deleted gives way", () => {
  const places = new AppPlaces();
  const described = {
    places: PLACES,
    perspectives: [{ id: "app", title: "App", icon: "x", places: PLACES }],
  };
  places.start(described, "alice/a");
  places.enter("build");
  const own = { placed: {}, perspectives: [mine("own:0", PLACES, { mine: false, shared: true })] };
  places.own(own);
  expect([places.perspective()?.id, places.front()?.id]).toEqual(["app", "build"]);
  places.save();
  const more = { ...own, perspectives: [mine("own:1", PLACES), ...own.perspectives] };
  // kept, and not yet told that it is the one chosen
  places.own(more, "app");
  expect(places.perspective()?.id).toBe("app");
  places.own(more, "own:1");
  expect([places.saved()?.id, places.front()?.id]).toEqual(["own:1", "build"]);
  expect(places.toggled("x/notes", "build")).toEqual({ "x/notes": ["build", "notes"] });
  // a copy leaves out what the one it is made from leaves out
  places.own({ ...more, perspectives: [mine("own:1", PLACES, { without: ["x/git"] })] });
  expect(places.without()).toEqual(["x/git"]);
  places.own(more);
  // the page loaded again, before it is told
  const again = new AppPlaces();
  again.start(described, "alice/a");
  expect(again.perspective()?.id).toBe("own:1");
  places.own(own);
  expect([places.perspective()?.id, places.front()?.id]).toEqual(["app", "build"]);
});

it("beside a perspective somebody made, an application without places has the standard ones", () => {
  const places = new AppPlaces();
  const standard = { id: "app", title: "App", icon: "x", places: PLACES };
  places.start({ perspectives: [standard] }, "alice/b");
  expect(places.on).toBe(false);
  places.own({ placed: {}, perspectives: [mine("own:1", PLACES.slice(1))] });
  expect(places.perspectives().map((p) => p.id)).toEqual(["app", "own:1"]);
  expect([places.on, places.list().length]).toEqual([true, 3]);
});

it("put back as it was made, the front place takes no view that was open before", () => {
  const places = new AppPlaces();
  const perspectives = ["app", "other"].map((id) => ({ id, title: id, icon: "x", places: PLACES }));
  places.start({ places: PLACES, perspectives }, "alice/c");
  places.own({ perspectives: [], placed: { app: { "x/git": ["files"] } } });
  const open = [
    { id: "jobs", by: "x/jobs" },
    { id: "git", by: "x/git" },
  ];
  places.settle(open);
  expect([places.of("jobs", "x/jobs"), places.of("git", "x/git")]).toEqual([[], ["files"]]);
  places.reset();
  places.own({ perspectives: [], placed: {} });
  places.settle(open);
  expect([places.of("jobs", "x/jobs"), places.of("git", "x/git")]).toEqual([[], []]);
});
