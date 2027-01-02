// @vitest-environment jsdom
// Maps without WebGL: who draws them, and what their tiles are made of.

import { expect, test, vi } from "vitest";
import { drawSimply, drawsSimply, hasWebGL, onDrawing } from "../client/look.js";
import { shapesAt, simpleBase, without } from "../client/simple.js";
import { pageWith, tileOf } from "./tile.js";

const AT = "fragment://a/tiles/{z}/{x}/{y}";
const ids = async (view: ReturnType<typeof shapesAt>, z: number, x: number, y: number) =>
  ((await view.tileCache.get({ z, x, y })).get("a") ?? []).map(({ props }) => props.id);

test("a browser without WebGL draws simply, whatever was chosen", () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  const told = vi.fn();
  const off = onDrawing(told);
  expect(hasWebGL()).toBe(false);
  expect(drawsSimply()).toBe(true);
  drawSimply(true);
  drawSimply(false);
  expect(drawsSimply()).toBe(true);
  expect(told).toHaveBeenCalledTimes(2);
  off();
});

test("with WebGL it is somebody's choice, which this browser keeps", async () => {
  vi.resetModules();
  const lost = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    getExtension: () => ({ loseContext: lost }),
  } as never);
  const look = await import("../client/look.js");
  expect(look.drawsSimply()).toBe(false);
  expect(lost).toHaveBeenCalledOnce();
  look.drawSimply(true);
  expect(look.drawsSimply()).toBe(true);
  expect(localStorage.getItem("org.statewalker.map-archives/drawing")).toBe("simple");
  look.drawSimply(false);
  expect(look.drawsSimply()).toBe(false);
});

test("where a base map has no tile the one above is shown larger, and an empty one is empty", async () => {
  const page = pageWith({
    "0/0/0": tileOf({
      a: [
        { id: "west", at: [512, 512] },
        { id: "east", at: [3072, 1024], side: 512 },
      ],
    }),
    "1/0/0": 204,
  });
  const view = shapesAt(page, AT, { deepest: 4, sparse: true });
  expect(await ids(view, 0, 0, 0)).toEqual(["west", "east"]);
  expect(await ids(view, 1, 0, 0)).toEqual([]);
  // 2/3/* is not there, nor 1/1/0: both come from the world's one tile
  expect(await ids(view, 2, 3, 2)).toEqual([]);
  expect(await ids(view, 2, 3, 1)).toEqual(["east"]);
  const [east] = (await view.tileCache.get({ z: 2, x: 3, y: 1 })).get("a") ?? [];
  // it begins at the fourth quarter of the world, and a tile is 512 pixels wide
  expect(east?.bbox).toEqual({ minX: 0, minY: 0, maxX: 256, maxY: 256 });
  // the world was asked for once
  expect(page.asked.filter((name) => name === "0/0/0")).toHaveLength(1);
});

test("another source with no tile tells it", async () => {
  const view = shapesAt(pageWith({}), AT, { deepest: 4, from: 2 });
  expect(await ids(view, 1, 0, 0)).toEqual([]);
  await expect(ids(view, 2, 0, 0)).rejects.toThrow("404");
});

test("only the tiles that became wrong are asked for anew", async () => {
  const page = pageWith({ "1/0/0": tileOf({ a: [] }), "1/1/0": tileOf({ a: [] }) });
  const view = shapesAt(page, AT, { deepest: 4 });
  await ids(view, 1, 0, 0);
  await ids(view, 1, 1, 0);
  const next = without(view, [{ z: 1, x: 1, y: 0 }]);
  await ids(next, 1, 0, 0);
  await ids(next, 1, 1, 0);
  expect(page.asked).toEqual(["1/0/0", "1/1/0", "1/1/0"]);
});

test("without any base map the outline of the land is drawn", async () => {
  const drawn = { rev: "a", deepest: 0, credits: "", regions: 0 } as never;
  const { sources, paint, labels, background } = simpleBase(pageWith({}), drawn, "light", "en");
  expect([...sources.keys()]).toEqual(["land"]);
  expect([paint.length, labels.length, background]).toEqual([1, 0, "#80deea"]);
  const land = (await sources.get("land")?.getDisplayTile({ z: 0, x: 0, y: 0 }))?.data.get("land");
  expect(land?.length).toBeGreaterThan(50);
  const with_ = simpleBase(
    pageWith({}),
    { ...(drawn as object), regions: 1 } as never,
    "dark",
    "en",
  );
  expect([...with_.sources.keys()]).toEqual(["land", "base"]);
  // all its rules draw the base map's tiles
  expect(with_.paint.slice(1).every(({ dataSource }) => dataSource === "base")).toBe(true);
});
