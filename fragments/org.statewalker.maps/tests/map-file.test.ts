// A map's file: what it holds, what a person may leave out, and what a change leaves as it was.

import { expect, test } from "vitest";
import {
  changed,
  fileFrom,
  lookAt,
  type MapFile,
  parsed,
  uriOf,
  written,
} from "../src/map-file.js";

const file = (json: object) => parsed(JSON.stringify(json)) as MapFile;

test("an empty file is a map of the world, and one written by hand may leave most out", () => {
  expect((parsed("") as MapFile).map).toEqual({
    center: [10, 30],
    zoom: 1,
    look: "auto",
    relief: "off",
    places: [],
    layers: [],
  });
  const { map } = file({
    zoom: 99,
    look: "pink",
    places: [
      { at: [2, 48], name: "Paris" },
      { id: "1", at: [3, 49], color: 7 },
    ],
  });
  expect(map).toMatchObject({ zoom: 20, look: "auto" });
  expect(map.places).toEqual([
    { id: "1", at: [2, 48], name: "Paris" },
    { id: "1'", at: [3, 49] },
  ]);
});

test("what is no map says why", () => {
  expect(parsed("{")).toHaveProperty("reason");
  expect(parsed("[]")).toEqual({ reason: "it holds no JSON object" });
  expect(parsed('{"map":2}')).toEqual({ reason: '"map" is not 1' });
  expect(parsed('{"places":{}}')).toEqual({ reason: '"places" is no list' });
  expect(parsed('{"places":[{"at":[1,2]},{"at":[1,200]}]}')).toEqual({
    reason: 'place 2 has no "at": [longitude, latitude]',
  });
});

test("how the ground is shown is in the file only when it is not flat", () => {
  const flat = file({ zoom: 3 });
  const deep = changed(flat, { relief: "ground", pitch: 40, bearing: 90 });
  if (typeof deep === "string") throw new Error(deep);
  expect(deep.file.map).toMatchObject({ relief: "ground", pitch: 40, bearing: 90 });
  const back = changed(deep.file, deep.undo);
  if (typeof back === "string") throw new Error(back);
  expect(written(back.file)).toBe(written(flat));
  // a map seen from above stays so, as 0 is not what is usual in 3D
  const above = changed(deep.file, { pitch: 0 });
  expect(above).toMatchObject({ file: { map: { pitch: 0 } }, undo: { pitch: 40 } });
  expect(file({ relief: "high", pitch: 900, bearing: "up" }).map).toMatchObject({
    ...{ relief: "off", pitch: 70 },
  });
});

test("a change is taken back by its undo, and what nobody here knows stays", () => {
  const was = file({
    map: 1,
    title: "Trip",
    ours: { kept: true },
    places: [
      { id: "a", at: [1, 1], name: "A", stars: 3 },
      { id: "b", at: [2, 2], text: "B" },
    ],
  });
  const made = changed(was, {
    title: "",
    zoom: 5,
    put: [{ id: "a", at: [9, 9], name: "", color: "#123456" }, { at: [3, 3] }],
    remove: ["b"],
  });
  if (typeof made === "string") throw new Error(made);
  const { json, map } = made.file;
  expect(json).toMatchObject({ ours: { kept: true } });
  expect(json).not.toHaveProperty("title");
  expect((json.places as object[])[0]).toEqual({ id: "a", at: [9, 9], stars: 3, color: "#123456" });
  expect(made.ids).toEqual(["a", map.places[1]?.id]);
  expect(map.places).toHaveLength(2);

  const undone = changed(made.file, made.undo);
  if (typeof undone === "string") throw new Error(undone);
  expect(undone.file.map).toEqual({ ...was.map });
  // and that is taken back again
  const again = changed(undone.file, undone.undo);
  if (typeof again === "string") throw new Error(again);
  expect(again.file.map).toEqual(map);
});

test("a new place needs to be somewhere, and there is an end to them", () => {
  expect(changed(file({}), { put: [{ name: "Nowhere" }] })).toBe("no-at");
  const places = Array.from({ length: 2000 }, () => ({ at: [1, 1] }));
  expect(changed(file({ places }), { put: [{ at: [1, 1] }] })).toBe("too-many");
});

test("the text has a place a line, and reads as what was written", () => {
  const was = file({ title: "Trip", places: [{ at: [1, 2] }, { at: [3, 4] }] });
  const text = written(was);
  expect(text.split("\n").filter((l) => l.includes('"at"'))).toHaveLength(2);
  expect(parsed(text)).toMatchObject({ map: was.map });
  expect(written(parsed("") as MapFile)).toBe('{\n  "map": 1,\n  "places": []\n}\n');
});

test("an area is seen whole", () => {
  const { center, zoom } = lookAt([1.85, 48.55, 2.81, 49.19]);
  expect(center[0]).toBeCloseTo(2.33, 2);
  expect(center[1]).toBeCloseTo(48.87, 1);
  expect(zoom).toBeGreaterThan(8);
  expect(zoom).toBeLessThan(10);
  expect(lookAt([-180, -85, 180, 85]).zoom).toBe(0);
});

test("a layer's file is a path from the map's folder, and never above its project", () => {
  const map = "resource://notes/trips/paris.map.json";
  for (const [file, uri] of [
    ["shops.geojson", "resource://notes/trips/shops.geojson"],
    ["../data/shops.geojson", "resource://notes/data/shops.geojson"],
    ["resource://other/a.geojson", "resource://other/a.geojson"],
  ] as const) {
    expect(uriOf(map, file)).toBe(uri);
    expect(fileFrom(map, uri)).toBe(file);
  }
  expect(uriOf(map, "/a.geojson")).toBe("resource://notes/a.geojson");
  expect(uriOf(map, "../../a.geojson")).toBeUndefined();
  expect(uriOf(map, "https://example.com/a.geojson")).toBeUndefined();
});
