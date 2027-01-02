// The perspectives of a workspace (src/perspectives.ts): the places of its application and of those
// installed into it, and the views their tags take.

import {
  type AnyFragment,
  type Application,
  type ApplicationPlace,
  command,
  contribute,
  defineFragment,
  placesIn,
  placeViews,
  Registry,
  STANDARD_PLACES,
  VIEW_TAGS,
} from "@statewalker/core.sdk";
import { declare, s } from "@statewalker/core.sdk/schema";
import { beforeEach, expect, test } from "vitest";
import { perspectivesOf } from "../src/perspectives.js";

const ID = "org.example.views";
const view = (name: string, tags: string[], item: object = {}) =>
  command(
    declare(ID).command(name, { title: name, access: "read", tags, output: s.object({}) }),
    async () => ({}),
    { menu: { menu: "view", ...item } },
  );
let registry: Registry;
const add = (id: string, ...contributes: ReturnType<typeof view>[]) =>
  contribute(registry, defineFragment({ id, contributes }), async () => undefined, {} as never);
beforeEach(() => {
  registry = new Registry();
  add(
    ID,
    view("map", ["notes.links", "files"], { order: 5 }),
    view("explorer", ["files"]),
    view("notes", ["notes"]),
    view("git", ["git", "development"]),
    view("zoom", ["files"], { args: { by: 2 } }),
    view("odd", ["weather"]),
  );
});
const at = (name: string) => `${ID}/${name}`;
const place = (id: string, views: string[], takes?: string[]): ApplicationPlace => ({
  id,
  title: id,
  icon: "folder",
  views: views.map(at),
  ...(takes ? { takes } : {}),
});
const seen = (places: readonly ApplicationPlace[]) =>
  Object.fromEntries(places.map((p) => [p.id, p.views.map((v) => String(v).split("/")[1])]));

test("a place takes, after its own views, those of its tags that no place names", () => {
  const places = [
    place("files", ["explorer"], ["files"]),
    place("build", [], ["development"]),
    place("named", ["notes", "gone"]),
    place("empty", ["gone"], ["sharing"]),
  ];
  expect(seen(placesIn(places, registry))).toEqual({
    files: ["explorer", "map"],
    build: ["git"],
    named: ["notes"],
  });
  // a tag takes those under it
  expect(seen(placesIn([place("links", [], ["notes"])], registry))).toEqual({
    links: ["notes", "map"],
  });
});

test("a group of tabs takes its views by tags too, and stays after what its place takes", () => {
  const links = { title: "Links", icon: "link", tabs: [at("gone")], takes: ["notes.links"] };
  const files = { ...place("files", [], ["files"]), views: [links] };
  const [shown] = placesIn([files], registry);
  expect(shown).toEqual({
    id: "files",
    title: "files",
    icon: "folder",
    views: [
      at("explorer"),
      { title: "Links", icon: "link", tabs: [at("map")], takes: ["notes.links"] },
    ],
    takes: ["files"],
  });
  // kept and asked again, it is the same; what somebody took out is not taken again
  expect(placesIn([shown as ApplicationPlace], registry)).toEqual([shown]);
  expect(seen(placesIn([place("files", [], ["files"])], registry, [at("map")]))).toEqual({
    files: ["explorer"],
  });
  expect(
    placesIn([{ ...files, views: [{ ...links, takes: ["web"] }], takes: [] }], registry),
  ).toEqual([]);
});

test("a person puts a view in other places, or in none", () => {
  const links = { title: "Links", icon: "link", tabs: [at("map"), at("odd")] };
  const places = [
    { ...place("files", ["explorer", "notes"]), views: [at("explorer"), at("notes"), links] },
    place("build", ["git"]),
  ];
  const moved = { [at("notes")]: ["build"], [at("map")]: [], [at("git")]: ["gone"] };
  expect(placeViews(places, moved).map((p) => p.views)).toEqual([
    [at("explorer"), { ...links, tabs: [at("odd")] }],
    [at("git"), at("notes")],
  ]);
  // already there: as it was
  expect(placeViews(places, { [at("explorer")]: ["files"] })).toEqual(places);
  expect(placeViews(places)).toEqual(places);
});

const own = (places?: ApplicationPlace[]): Application => ({
  id: "org.example.app",
  version: "1.0.0",
  title: "Mine",
  fragments: [ID],
  ...(places ? { places } : {}),
});
const installed = (id: string, places?: ApplicationPlace[]): AnyFragment =>
  defineFragment({
    id,
    title: id.split(".").at(-1),
    application: { icon: "house", ...(places ? { places } : {}) },
  });
const ids = (app: Application, ...fragments: AnyFragment[]) =>
  perspectivesOf(app, fragments, registry).map((p) => p.id);

test("the workspace's application has one; without places it is that of the standard ones", () => {
  expect(ids(own())).toEqual(["org.example.app"]);
  expect(ids(own(), installed("org.example.plain"))).toEqual(["org.example.app"]);
  expect(ids(own([place("files", ["explorer"])]))).toEqual(["org.example.app"]);
});

test("an installed application with places brings one, and every view keeps a place in one", () => {
  const home = installed("org.example.home", [place("papers", ["explorer"])]);
  const [mine, other, ...rest] = perspectivesOf(own(), [home], registry);
  // an application without places of its own gets the standard ones
  expect(seen(mine?.places ?? [])).toEqual({
    files: ["explorer", "map"],
    notes: ["notes", "map"],
    build: ["git"],
  });
  expect(other).toMatchObject({ id: "org.example.home", title: "home", icon: "house" });
  expect(rest).toEqual([]);
  const few = [place("files", ["explorer"])];
  expect(ids(own(few), home)).toEqual(["org.example.app", "org.example.home", "everything"]);
  const all = VIEW_TAGS.map((tag) => STANDARD_PLACES[tag]);
  expect(ids(own(all), home)).toEqual(["org.example.app", "org.example.home"]);
  // one whose views are all missing is none
  expect(ids(own(all), installed("org.example.none", [place("x", ["gone"])]))).toEqual([
    "org.example.app",
  ]);
});

test("two places of an installed application have two ids", () => {
  const twice = [place("a", ["explorer"]), place("a", ["notes"])];
  expect(() => addOne(installed("org.example.twice", twice))).toThrow(/two places are called "a"/);
});
const addOne = (fragment: AnyFragment) =>
  contribute(registry, fragment, async () => undefined, {} as never);
