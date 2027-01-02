// A GeoJSON file: read piece by piece into its instance's tables, shown by tiles cut from them, and
// written again with what was changed.

import { Subscriber } from "@statewalker/core.host/testing";
import { OpenResource } from "@statewalker/system.files/api";
import { describe, expect, it, vi } from "vitest";
import type { EditorModel } from "../src/views.js";
import { application } from "./application.js";

const MAP = "resource://notes/map.geojson";
const square = (x: number, y: number, size: number, properties: object = {}) => ({
  type: "Feature",
  properties,
  geometry: {
    type: "Polygon",
    coordinates: [
      [
        [x, y],
        [x + size, y],
        [x + size, y + size],
        [x, y + size],
        [x, y],
      ],
    ],
  },
});
const file = (...features: object[]) =>
  JSON.stringify({ type: "FeatureCollection", name: "Fields", features });

const FIELDS = file(
  square(2.35, 48.85, 0.01, { name: "Big", fill: "#ff0000", crop: "wheat" }),
  square(2.354, 48.854, 0.001, { crop: "rye" }),
  {
    type: "Feature",
    id: 7,
    properties: null,
    geometry: { type: "Point", coordinates: [2.37, 48.86] },
  },
  {
    type: "Feature",
    properties: { stroke: "#00ff00", "stroke-width": 4 },
    geometry: {
      type: "LineString",
      coordinates: [
        [2.34, 48.85],
        [2.35, 48.86],
        [2.36, 48.85],
      ],
    },
  },
);

describe("a file of shapes", () => {
  it("is listed as objects, with what their features say", async () => {
    const { run, ...its } = await application();
    await its.write(FIELDS, MAP);
    const { total, objects } = await run.readDrawing({ file: MAP });
    expect(total).toBe(4);
    expect(
      objects.map(({ object }) => [object.id, object.kind, object.name, object.style]),
    ).toEqual([
      ["1", "path", "Big", { fill: "#ff0000", stroke: "#6a86a8", width: 1 }],
      ["2", "path", undefined, { fill: "#c9d8ea", stroke: "#6a86a8", width: 1 }],
      ["3", "ellipse", undefined, { fill: "#c2452d" }],
      ["4", "path", undefined, { stroke: "#00ff00", width: 4 }],
    ]);
    // the first place is in the middle, and a unit is a meter there
    const [big] = objects;
    expect(big?.box?.x).toBeCloseTo(0, 1);
    expect(big?.box?.w).toBeCloseTo(0.01 * 111_320 * Math.cos((48.85 * Math.PI) / 180), -1);
  });

  it("changes one feature and leaves the others as they were written", async () => {
    const { run, ...its } = await application();
    await its.write(FIELDS, MAP);
    const moved = await run.editDrawing({
      file: MAP,
      steps: [{ do: "transform", ids: ["2"], move: [100, 0] }],
    });
    expect(moved).toMatchObject({ changed: 1, ids: [["2"]] });
    const now = JSON.parse(await its.read(MAP));
    const was = JSON.parse(FIELDS);
    expect(now.name).toBe("Fields");
    expect([now.features[0], now.features[2], now.features[3]]).toEqual([
      was.features[0],
      was.features[2],
      was.features[3],
    ]);
    expect(now.features[1].properties).toEqual({ crop: "rye" });
    expect(now.features[1].geometry.coordinates[0][0][0]).toBeGreaterThan(2.355);
    expect(now.features[1].geometry.coordinates[0][0][1]).toBeCloseTo(48.854, 5);
    await run.undoDrawing({ file: MAP });
    expect(JSON.parse(await its.read(MAP))).toEqual(was);
    await run.redoDrawing({ file: MAP });
    expect(JSON.parse(await its.read(MAP))).toEqual(now);
  });

  it("cuts an area out of all it touches, and takes that back", async () => {
    const { run, ...its } = await application();
    await its.write(FIELDS, MAP);
    const { ids } = await run.editDrawing({
      file: MAP,
      steps: [
        {
          do: "create",
          kind: "rectangle",
          id: "knife",
          x: 100,
          y: -500,
          props: { w: 100, h: 400 },
        },
        { do: "cut", by: "knife" },
      ],
    });
    expect(ids[1]).toEqual(["1"]);
    const [big, ...rest] = JSON.parse(await its.read(MAP)).features;
    expect(rest).toHaveLength(3);
    expect(big.properties).toEqual({ name: "Big", fill: "#ff0000", crop: "wheat" });
    expect(big.geometry.type).toBe("Polygon");
    expect(big.geometry.coordinates.flat()).toHaveLength(10);
    await run.undoDrawing({ file: MAP });
    expect(JSON.parse(await its.read(MAP))).toEqual(JSON.parse(FIELDS));
  });

  it("cuts out a point whose middle is in the area, and leaves one beside it", async () => {
    const { run, ...its } = await application();
    const point = (x: number) => ({
      type: "Feature",
      properties: {},
      geometry: { type: "Point", coordinates: [x, 0] },
    });
    const at = [300, 348, 380, 449];
    await its.write(file(...at.map(point)), MAP);
    const props = { w: 100, h: 100 };
    // the first point is the middle: the area is from 351 to 451, and the last ring is half out of it
    const knife = { do: "create", kind: "rectangle", id: "knife", x: 51, y: -50, props } as const;
    await run.editDrawing({ file: MAP, steps: [knife, { do: "cut", by: "knife" }] });
    const { features } = JSON.parse(await its.read(MAP));
    const left = features.flatMap(({ geometry }: ReturnType<typeof point>) =>
      geometry.type === "Point" ? geometry.coordinates[0] : [],
    );
    expect(left).toEqual([300, 348]);
  });

  it("keeps what was changed here when somebody else writes the file", async () => {
    const { run, ...its } = await application();
    await its.write(FIELDS, MAP);
    await run.editDrawing({ file: MAP, steps: [{ do: "remove", ids: ["3"] }] });
    const now = JSON.parse(await its.read(MAP));
    expect(now.features).toHaveLength(3);
    await its.write(JSON.stringify({ ...now, features: now.features.slice(1) }), MAP);
    const { total } = await run.readDrawing({ file: MAP });
    expect(total).toBe(2);
  });

  it("writes nothing over what a program outside writes meanwhile", async () => {
    const { run, ...its } = await application();
    await its.write(FIELDS, MAP);
    await run.readDrawing({ file: MAP });
    await its.behind(MAP, FIELDS.replace("wheat", "barley"), true);
    await run.editDrawing({ file: MAP, steps: [{ do: "remove", ids: ["3"] }] });
    const now = await its.read(MAP);
    expect(now).toContain("barley");
    expect(JSON.parse(now).features).toHaveLength(3);
  });

  it("says what such a file can't hold, and where it can't be read", async () => {
    const { run, ...its } = await application();
    await its.write(FIELDS, MAP);
    const edit = (...steps: never[]) => run.editDrawing({ file: MAP, steps });
    const refused = { code: "bad-step", data: { step: 1 } };
    await expect(edit({ do: "group", ids: ["1", "2"] } as never)).rejects.toMatchObject(refused);
    const text = { do: "create", kind: "text", props: { text: "Hello" } };
    await expect(edit(text as never)).rejects.toMatchObject(refused);
    await expect(edit({ do: "remove", ids: ["99"] } as never)).rejects.toMatchObject({
      code: "no-object",
    });
    expect(JSON.parse(await its.read(MAP))).toEqual(JSON.parse(FIELDS));
    await its.write(`{"type":"FeatureCollection","features":[\n{"type":"Feature",}\n]}`, MAP);
    await expect(run.readDrawing({ file: MAP })).rejects.toMatchObject({
      code: "unreadable",
      data: { file: "map.geojson", line: 2 },
    });
    // JSON has words for numbers that are none, and for some that no map has
    for (const far of ["[1e999,0]", "[0,-1e999]", "[1e300,0]"]) {
      const point = (at: string) =>
        `{"type":"Feature","properties":{},"geometry":{"type":"Point","coordinates":${at}}}`;
      const all = `{"type":"FeatureCollection","features":[\n${point("[0,0]")},\n${point(far)}]}`;
      await its.write(all, MAP);
      await expect(run.readDrawing({ file: MAP })).rejects.toMatchObject({
        code: "unreadable",
        data: { line: 3 },
      });
    }
  });

  it("is made anew, and makes room for places far from each other", async () => {
    const { run, ...its } = await application();
    const town = (x: number, y: number) => ({
      ...{ type: "Feature", properties: {} },
      geometry: { type: "Point", coordinates: [x, y] },
    });
    await its.write(file(town(2.35, 48.85), town(151.2, -33.87)), MAP);
    const { objects, box } = await run.readDrawing({ file: MAP });
    expect(objects).toHaveLength(2);
    expect(box?.w).toBeGreaterThan(50_000);
    const other = "resource://notes/other.geojson";
    const props = { w: 100, h: 50 };
    await run.newDrawing({ file: other, steps: [{ do: "create", kind: "rectangle", props }] });
    const { features } = JSON.parse(await its.read(other));
    expect(features).toHaveLength(1);
    expect(features[0].geometry.type).toBe("Polygon");
  });

  it("shows its shapes in tiles, each made anew when something in it changed", async () => {
    const { run, ...its } = await application();
    await its.write(FIELDS, MAP);
    const at = await its.tiles(MAP);
    const seen = (await its.seen(`${at}/0/0/0`)).map(({ layer, id }) => `${layer} ${id}`);
    // the areas are smaller than a pixel there
    expect(seen).toEqual(["g0 3"]);
    const near = await its.seen(`${at}/10/512/511`);
    expect(new Set(near.map(({ layer, id }) => `${layer} ${id}`))).toEqual(
      new Set(["f0 1", "f0 2", "l0 1", "l0 2", "l0 4", "t0 1"]),
    );
    const told = await its.changes(() =>
      run.editDrawing({
        file: MAP,
        steps: [{ do: "style", ids: ["2"], style: { fill: "#123456" } }],
      }),
    );
    expect(told).toContain("10/512/511");
    const after = await its.seen(`${at}/10/512/511`);
    expect(after.find(({ layer, id }) => layer === "f0" && id === "2")?.c).toBe("#123456");
  });

  it("is read by a viewer, changed by none, and hidden from a stranger", async () => {
    const { app, as, ...its } = await application();
    await its.write(FIELDS, MAP);
    const at = await its.tiles(MAP);
    await app.call("share", "vera", "viewer");
    expect((await as("vera").readDrawing({ file: MAP })).total).toBe(4);
    const steps = [{ do: "remove" as const, ids: ["1"] }];
    await expect(as("vera").editDrawing({ file: MAP, steps })).rejects.toThrow();
    await app.call("setRules", [{ path: MAP, mode: "hidden", role: "viewer" }]);
    await expect(as("vera").readDrawing({ file: MAP })).rejects.toThrow();
    expect((await its.ask("vera", `${at}/0/0/0`)).status).toBe(404);
  });

  it("writes what a large file doesn't have yet before it gets another kind of name", async () => {
    const { run, ...its } = await application();
    const many = Array.from({ length: 300 }, (_, i) =>
      square(2 + i * 0.001, 48, 0.0008, { note: "n".repeat(9000) }),
    );
    await its.write(file(...many), MAP);
    await run.editDrawing({ file: MAP, steps: [{ do: "remove", ids: ["5"] }] });
    const other = "resource://notes/map.json";
    await its.move(MAP, other);
    expect(JSON.parse(await its.read(other)).features).toHaveLength(299);
  });

  it("reads a large file while nobody waits, and writes it a while after a change", async () => {
    const { run, ...its } = await application();
    const many = Array.from({ length: 36_000 }, (_, i) =>
      square(2 + (i % 200) * 0.001, 48 + Math.floor(i / 200) * 0.001, 0.0008, {
        plot: i,
        note: "n".repeat(60),
      }),
    );
    await its.write(file(...many), MAP);
    await its.failing(MAP);
    // the storage failed, and not the file: a page that shows it says so, and it is read again
    const tab = new Subscriber("tab", await its.app.connect());
    const { surfaceId } = (await its.app.run(OpenResource, { uri: MAP })) as { surfaceId: string };
    const shown = () => tab.model(surfaceId) as EditorModel | undefined;
    await vi.waitFor(() => expect(shown()?.problem).toContain("fetch failed"), 10_000);
    await expect(run.readDrawing({ file: MAP })).rejects.toMatchObject({
      code: "unreadable",
      data: { reason: "fetch failed" },
    });
    await vi.waitFor(() => expect(shown()?.tiles).toBeTruthy(), { timeout: 40_000, interval: 300 });
    // another one is read anew
    await its.write(file(...many, square(3, 48, 0.001)), MAP);
    many.push(square(3, 48, 0.001));
    const first = await run.readDrawing({ file: MAP, rows: 1 }).catch((e) => e);
    expect(first).toMatchObject({ code: "reading", data: { file: "map.geojson" } });
    const total = () =>
      run.readDrawing({ file: MAP, rows: 1 }).then(
        (its) => its.total,
        () => 0,
      );
    await vi.waitFor(async () => expect(await total()).toBe(36_001), {
      timeout: 40_000,
      interval: 300,
    });
    // far out it is shown by some of them until all are in
    const at = await its.tiles(MAP);
    expect((await its.seen(`${at}/6/32/31`)).length).toBeGreaterThan(100);
    await run.editDrawing({ file: MAP, steps: [{ do: "remove", ids: ["5"] }] });
    const written = async () => JSON.parse(await its.read(MAP)).features.length;
    await vi.waitFor(async () => expect(await written()).toBe(36_000), {
      timeout: 40_000,
      interval: 1000,
    });
    expect(await total()).toBe(36_000);
  }, 120_000);
});
