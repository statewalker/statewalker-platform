// A GeoJSON file as a layer of maps: described and searched, changed with an undo, and given to the page
// as the tiles that all maps of the web have.

import { describe, expect, it, vi } from "vitest";
import { application, LAYER } from "./application.js";

const square = (x: number, y: number, size: number) => [
  [
    [x, y],
    [x + size, y],
    [x + size, y + size],
    [x, y + size],
    [x, y],
  ],
];
const feature = (type: string, coordinates: unknown, properties: object | null = {}) => ({
  type: "Feature",
  properties,
  geometry: { type, coordinates },
});
const file = (...features: object[]) => JSON.stringify({ type: "FeatureCollection", features });
const TOWN = file(
  feature("Polygon", square(2.35, 48.85, 0.01), { name: "Big", use: "school", floors: 3 }),
  feature("Polygon", square(2.3505, 48.8505, 0.001), { use: "shop", floors: 1, fill: "#ff0000" }),
  feature("Point", [2.37, 48.86], { use: "shop", open: true }),
  feature(
    "LineString",
    [
      [2.34, 48.85],
      [2.35, 48.87],
      [2.36, 48.85],
    ],
    { name: "Road_1" },
  ),
  feature(
    "MultiPoint",
    [
      [2.3, 48.8],
      [2.31, 48.8],
    ],
    null,
  ),
);
/** The tile of a place. */
const tileAt = (lng: number, lat: number, z: number) => {
  const s = Math.sin((lat * Math.PI) / 180);
  const y = 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
  return `${z}/${Math.floor((lng / 360 + 0.5) * 2 ** z)}/${Math.floor(y * 2 ** z)}`;
};

describe("a layer", () => {
  it("says what it holds", async () => {
    const { run, ...its } = await application();
    await its.write(TOWN);
    const said = await run.describeLayer({ file: LAYER, property: "use" });
    expect(said).toMatchObject({
      ...{ count: 5, points: 2, lines: 1, areas: 2 },
      fields: [
        { name: "name", type: "text", count: 2 },
        { name: "use", type: "text", count: 3 },
        { name: "floors", type: "number", count: 2, min: 1, max: 3 },
        { name: "fill", type: "text", count: 1 },
        { name: "open", type: "yes/no", count: 1 },
      ],
      values: {
        different: 2,
        most: [
          { value: "shop", count: 2 },
          { value: "school", count: 1 },
        ],
        steps: [],
      },
    });
    expect(said.box?.map((v: number) => Math.round(v * 100) / 100)).toEqual([
      2.3, 48.8, 2.37, 48.87,
    ]);
    const { values } = await run.describeLayer({ file: LAYER, property: "floors" });
    expect(values?.steps).toEqual([1, 3]);
    expect((await run.describeLayer({ file: LAYER, property: 'no"ne' })).values?.different).toBe(0);
  });

  it("finds what lies in an area, near a place, and with what it says", async () => {
    const { run, ...its } = await application();
    await its.write(TOWN);
    const ids = async (query: object) =>
      (await run.findShapes({ file: LAYER, ...query })).shapes.map(({ id }) => id);
    expect(await ids({})).toEqual(["1", "2", "3", "4", "5"]);
    // the box around the road holds this corner, and the road is not there
    expect(await ids({ box: [2.341, 48.865, 2.343, 48.869] })).toEqual([]);
    expect(await ids({ box: [2.358, 48.858, 2.3581, 48.8581] })).toEqual(["1"]);
    expect(await ids({ box: [2.305, 48.79, 2.32, 48.81] })).toEqual(["5"]);
    const near = await run.findShapes({ file: LAYER, near: { at: [2.37, 48.861], meters: 900 } });
    expect(near.shapes.map(({ id, distance }) => [id, distance])).toEqual([
      ["3", expect.closeTo(111.3, 0)],
      ["1", expect.closeTo(740, -1)],
    ]);
    expect(await ids({ where: [{ property: "use", is: "shop" }] })).toEqual(["2", "3"]);
    expect(await ids({ where: [{ property: "open", is: true }] })).toEqual(["3"]);
    expect(await ids({ where: [{ property: "floors", min: 2 }] })).toEqual(["1"]);
    expect(await ids({ text: "ROAD_" })).toEqual(["4"]);
    expect(await ids({ text: "use" })).toEqual([]);
    expect(await ids({ text: "\u0443\u043b\u0438\u0446\u0430 ".repeat(40) })).toEqual([]);
    const floors = { property: "floors", min: 1, max: 3 };
    expect(await ids({ where: Array.from({ length: 20 }, () => floors) })).toEqual(["1", "2"]);
    expect(await ids({ ids: ["2", "77"], text: "shop" })).toEqual(["2"]);
    const page = await run.findShapes({ file: LAYER, from: 1, rows: 1, geometry: true });
    expect(page).toMatchObject({ total: 5, shapes: [{ id: "2", kind: "area" }] });
    expect(page.shapes[0]?.geometry).toMatchObject({ type: "Polygon" });
  });

  it("is drawn by the tiles of the web's maps, each shape with a property that is asked for", async () => {
    const { ask, seen, open, ...its } = await application();
    await its.write(TOWN);
    const near = tileAt(2.351, 48.851, 14);
    const plain = await seen(near);
    expect(new Set(plain.map(({ layer, id, c }) => `${layer} ${id} ${c ?? ""}`))).toEqual(
      new Set(["f0 1 ", "f0 2 #ff0000", "l0 1 ", "l0 2 ", "l0 4 "]),
    );
    const floors = (await seen(`${near}/floors`)).filter(({ layer }) => layer === "f0");
    expect(floors.map(({ id, v }) => [id, v])).toEqual([
      ["1", 3],
      ["2", 1],
    ]);
    const points = await seen(`${tileAt(2.305, 48.8, 12)}/use`);
    expect(points).toEqual([
      { layer: "g0", type: 1, id: "5" },
      { layer: "g0", type: 1, id: "5" },
    ]);
    const { tiles } = await open();
    expect((await ask("alice", `${tiles}/17/1/1`)).status).toBe(404);
    expect((await ask("alice", `${tiles}/1/1/1`, "POST")).status).toBe(405);
  });
});

describe("a change of a layer", () => {
  it("is in the file, in the tiles that showed it alone, and can be taken back", async () => {
    const { run, seen, changes, ...its } = await application();
    await its.write(TOWN);
    const [near, far] = [tileAt(2.351, 48.851, 14), tileAt(2.305, 48.8, 14)];
    await seen(near);
    await seen(`${near}/use`);
    await seen(far);
    const told = await changes(() =>
      run.changeShapes({
        file: LAYER,
        put: [{ id: "2", properties: { use: "café", fill: null } }],
      }),
    );
    expect(told).toEqual([near]);
    expect((await seen(`${near}/use`)).find(({ id }) => id === "2")?.v).toBe("café");
    const { features } = await its.read();
    expect(features[1].properties).toEqual({ use: "café", floors: 1 });
    expect(features[0]).toEqual(JSON.parse(TOWN).features[0]);

    const made = await run.changeShapes({
      file: LAYER,
      put: [{ geometry: { type: "Point", coordinates: [2.36, 48.86] }, properties: { n: 1 } }],
      remove: ["4"],
    });
    expect(made).toMatchObject({ changed: 2, ids: ["6"] });
    expect((await run.findShapes({ file: LAYER })).total).toBe(5);
    await run.undoShapes({ file: LAYER });
    await run.undoShapes({ file: LAYER });
    expect((await its.read()).features).toEqual(JSON.parse(TOWN).features);
    await run.redoShapes({ file: LAYER });
    expect((await its.read()).features[1].properties.use).toBe("café");
  });

  it("is made whole or not at all, and says what is wrong", async () => {
    const { run, ...its } = await application();
    await its.write(TOWN);
    const wrong = (args: object, code: string, data: object = {}) =>
      expect(run.changeShapes({ file: LAYER, ...args })).rejects.toMatchObject({ code, data });
    const good = { id: "1", properties: { use: "none" } };
    await wrong({ put: [good, { id: "9", properties: {} }] }, "no-shape", { id: "9" });
    await wrong({ put: [good, { properties: {} }] }, "bad-shape", { number: 2 });
    await wrong({ put: [{ geometry: { type: "Point" } }] }, "bad-shape", { number: 1 });
    await wrong(
      { put: [{ geometry: { type: "Point", coordinates: [448262, 5411932] } }] },
      "bad-shape",
      { reason: expect.stringContaining("WGS 84") },
    );
    await wrong({ put: [good], remove: ["1", "1"] }, "no-shape", { id: "1" });
    expect((await its.read()).features).toEqual(JSON.parse(TOWN).features);
    await expect(run.findShapes({ file: "resource://notes/a.geojson" })).rejects.toMatchObject({
      code: "not-found",
    });
    await expect(run.findShapes({ file: "resource://notes/a.json" })).rejects.toMatchObject({
      code: "not-a-layer",
    });
    await its.write('{"type":"FeatureCollection",\n"features":[{"type":"Feature",}]}', LAYER);
    await expect(run.findShapes({ file: LAYER })).rejects.toMatchObject({
      code: "unreadable",
      data: { line: 2 },
    });
  });

  it("made by a program outside is taken over, and its layer goes with a moved file", async () => {
    const { run, open, seen, ...its } = await application();
    await its.write(TOWN);
    const { tiles } = await open();
    await run.changeShapes({ file: LAYER, remove: ["1"] });
    await its.behind(file(feature("Point", [2.351, 48.851], { use: "new" })));
    expect(await seen(`${tileAt(2.351, 48.851, 14)}/use`)).toMatchObject([
      { layer: "g0", v: "new" },
    ]);
    await run.changeShapes({ file: LAYER, put: [{ id: "1", properties: { use: "ours" } }] });
    const moved = "resource://notes/city.geojson";
    await its.move(LAYER, moved);
    expect((await open(moved)).tiles).toBe(tiles);
    await run.changeShapes({ file: moved, put: [{ id: "1", properties: { use: "moved" } }] });
    expect((await its.read(moved)).features[0].properties.use).toBe("moved");
  });

  it("that is not in a large file yet is written before the file gets another kind of name", async () => {
    const { run, open, ...its } = await application();
    const many = Array.from({ length: 300 }, (_, i) =>
      feature("Point", [2 + i / 1000, 48], { use: "old", text: "x".repeat(9000) }),
    );
    await its.write(file(...many));
    await vi.waitFor(() => open(), { timeout: 20_000, interval: 200 });
    await run.changeShapes({ file: LAYER, put: [{ id: "1", properties: { use: "new" } }] });
    // the second could be one that is asked in SQL
    for (const [i, name] of ["town.json", "town.jsonl"].entries()) {
      const other = `resource://notes/${name}`;
      await its.move(LAYER, other);
      expect((await its.read(other)).features[0].properties.use).toBe(i ? "newer" : "new");
      if (i) break;
      await its.move(other, LAYER);
      await vi.waitFor(() => open(), { timeout: 20_000, interval: 200 });
      await run.changeShapes({ file: LAYER, put: [{ id: "1", properties: { use: "newer" } }] });
    }
  });

  it("is made by who may write alone, and a stranger sees neither shapes nor tiles", async () => {
    const { app, as, ask, open, ...its } = await application();
    await its.write(TOWN);
    const { tiles } = await open();
    await app.call("share", "vera", "viewer");
    expect((await as("vera").findShapes({ file: LAYER })).total).toBe(5);
    expect((await ask("vera", `${tiles}/0/0/0`)).status).toBe(200);
    await expect(as("vera").changeShapes({ file: LAYER, remove: ["1"] })).rejects.toThrow();
    await app.call("setRules", [{ path: LAYER, mode: "hidden", role: "viewer" }]);
    await expect(as("vera").findShapes({ file: LAYER })).rejects.toThrow();
    await expect(as("vera").describeLayer({ file: LAYER })).rejects.toThrow();
    expect((await ask("vera", `${tiles}/0/0/0`)).status).toBe(404);
  });
});

describe("a hundred thousand shapes", () => {
  it("are shown near and far, and one change costs the tiles that showed it", async () => {
    const { run, open, seen, changes, ...its } = await application();
    const many = Array.from({ length: 100_000 }, (_, i) =>
      feature("Polygon", square(2 + (i % 400) * 0.002, 48 + Math.floor(i / 400) * 0.002, 0.0015), {
        kind: `k${i % 7}`,
        n: i,
      }),
    );
    await its.write(file(...many));
    await vi.waitFor(() => open(), { timeout: 60_000, interval: 300 });
    const { box } = await open();
    expect(box?.[2]).toBeCloseTo(2.7995, 3);
    // far out small ones stand for many, all over where they are
    const [far, near] = [tileAt(2.4, 48.25, 6), tileAt(2.4, 48.25, 14)];
    expect((await seen(`${far}/kind`)).length).toBeGreaterThan(20);
    const all = async () => expect((await seen(`${far}/kind`)).length).toBeGreaterThan(300);
    await vi.waitFor(all, { timeout: 60_000, interval: 1500 });
    const shown = await seen(`${near}/kind`);
    expect(shown.length).toBeGreaterThan(20);
    expect(shown[0]?.v).toMatch(/^k\d$/);
    const from = Date.now();
    const found = await run.findShapes({ file: LAYER, near: { at: [2.4, 48.25], meters: 1000 } });
    expect(found.total).toBeGreaterThan(20);
    expect(Date.now() - from).toBeLessThan(1500);
    const [first] = found.shapes;
    const told = await changes(() =>
      run.changeShapes({ file: LAYER, put: [{ id: first?.id, properties: { kind: "other" } }] }),
    );
    expect(told).toContain(near);
    expect(told.length).toBeLessThan(20);
    const { values, part } = await run.describeLayer({ file: LAYER, property: "kind" });
    expect(part).toBeUndefined();
    expect(values?.different).toBe(8);
  }, 120_000);
});
