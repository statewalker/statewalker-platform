// The tiles: what each holds and in which order, which are cut again after a change, who gets them,
// and how long a large drawing takes.

import { testHost } from "@statewalker/core.host.node/testing";
import { boxOfTile, type Tile, tilesOver, ZOOM } from "@statewalker/geo.shape-tiles";
import { expect, test } from "vitest";
import type { Step } from "../src/api.js";
import { application, PLAN } from "./application.js";

const LONG = 60_000;
const COLOURS = ["#111111", "#222222", "#333333"];

/** A card with a text: an area, a line around it, words on it. */
const card = (i: number, x: number, y: number): Step[] => [
  {
    do: "create",
    id: `card${i}`,
    kind: "rectangle",
    x,
    y,
    style: { fill: COLOURS[i % 3] as string, stroke: "#ffffff", width: 2 },
    props: { w: 120, h: 60, r: 8 },
  },
  {
    do: "create",
    id: `text${i}`,
    kind: "text",
    x: x + 10,
    y: y + 10,
    style: { fill: "#ffffff" },
    props: { text: `Card ${i}`, w: 100 },
  },
];

test(
  "a tile holds what lies in it in its order, cards and texts over one another too",
  async () => {
    const { run, seen, tiles } = await application();
    await run.newDrawing({
      file: PLAN,
      steps: [card(0, 0, 0), card(1, 40, 20), card(2, 80, 40)].flat(),
    });
    const at = await tiles();
    const { left: x, top: y } = tilesOver({ x: 200, y: 200, w: 0, h: 0 }, ZOOM);
    const found = await seen(`${at}/${ZOOM}/${x}/${y}`);
    const ids = [...new Set(found.map(({ id }) => id))];
    expect(ids).toEqual(["card0", "text0", "card1", "text1", "card2", "text2"]);
    expect(found.filter(({ id }) => id === "text1").map(({ t }) => t)).toEqual(["Card", "1"]);
    // the words in the middle one's colour stand in the order of all, not after every area
    expect(found.findIndex(({ id }) => id === "text0")).toBeLessThan(
      found.findIndex(({ id }) => id === "card1"),
    );
    // the one below is brought to the front with its text
    await run.editDrawing({
      file: PLAN,
      steps: [{ do: "order", ids: ["card0", "text0"], to: "front" }],
    });
    const then = await seen(`${at}/${ZOOM}/${x}/${y}`);
    expect([...new Set(then.map(({ id }) => id))].slice(-2)).toEqual(["card0", "text0"]);
  },
  LONG,
);

test(
  "after a change exactly the tiles that showed it are cut again",
  async () => {
    const { run, seen, tiles, changes } = await application();
    const steps = [0, 1, 2, 3].flatMap((i) => card(i, i * 1000, 0));
    await run.newDrawing({ file: PLAN, steps });
    const at = await tiles();
    const asked: Tile[] = [];
    for (const z of [6, ZOOM]) {
      const { left, right, top, bottom } = tilesOver({ x: -500, y: -500, w: 4200, h: 1000 }, z);
      for (let x = left; x <= right; x++)
        for (let y = top; y <= bottom; y++) asked.push({ z, x, y });
    }
    const all = async () =>
      new Map(
        await Promise.all(
          asked.map(async ({ z, x, y }) => {
            const name = `${z}/${x}/${y}`;
            return [name, JSON.stringify(await seen(`${at}/${name}`))] as const;
          }),
        ),
      );
    const before = await all();
    const told = await changes(() =>
      run.editDrawing({
        file: PLAN,
        steps: [
          { do: "transform", ids: ["card1", "text1"], move: [0, 300] },
          { do: "style", ids: ["card1"], style: { fill: "#abcdef" } },
        ],
      }),
    );
    const meets = (name: string) => {
      const [z = 0, x = 0, y = 0] = name.split("/").map(Number);
      const box = boxOfTile({ z, x, y });
      return box.x < 1122 && box.x + box.w > 998 && box.y < 362 && box.y + box.h > -2;
    };
    expect(told.sort()).toEqual([...before.keys()].filter(meets).sort());
    const after = await all();
    for (const [name, was] of before)
      if (!told.includes(name)) expect(after.get(name), name).toBe(was);
    expect([...after.values()].some((tile) => tile.includes("#abcdef"))).toBe(true);
    expect([...after.values()].join()).not.toContain('"card1","c":"#222222"');
  },
  LONG,
);

test(
  "only who may read the file gets its tiles",
  async () => {
    const { app, run, ask, tiles } = await application();
    await run.newDrawing({ file: PLAN, steps: card(0, 0, 0) });
    await app.call("share", "vera", "viewer");
    const tile = `${await tiles()}/0/0/0`;
    expect((await ask("alice", tile)).status).toBe(200);
    expect((await ask("vera", tile)).status).toBe(200);
    expect((await ask("mallory", tile)).ok).toBe(false);
    await app.call("setRules", [{ path: PLAN, mode: "hidden", role: "viewer" }]);
    expect((await ask("vera", tile)).status).toBe(404);
    for (const path of ["tiles/none/0/0/0", `${tile}/0`, tile.replace("/0/0/0", "/1/2/0"), "other"])
      expect((await ask("alice", path)).status, path).toBe(404);
  },
  LONG,
);

test(
  "10,000 objects open in under a second",
  async () => {
    const { run, write, seen, tiles } = await application();
    const lines = Array.from({ length: 10_000 }, (_, i) => {
      const [x, y] = [(i % 100) * 90, Math.floor(i / 100) * 50];
      const order = `a${String(i).padStart(5, "0")}V`;
      return JSON.stringify(
        i % 2
          ? {
              id: `o${i}`,
              kind: "text",
              order,
              m: [1, 0, 0, 1, x, y],
              props: { text: `Number ${i}`, w: 90 },
            }
          : {
              id: `o${i}`,
              kind: "rectangle",
              order,
              m: [1, 0, 0, 1, x, y],
              style: { fill: "#ff4f00", stroke: "#111111" },
              props: { w: 120, h: 40, r: 6 },
            },
      );
    });
    await write(`${lines.join("\n")}\n`);
    const times: Record<string, number> = {};
    const timed = async <T>(what: string, work: () => Promise<T>) => {
      const from = Date.now();
      const answer = await work();
      times[what] = Date.now() - from;
      return answer;
    };
    const at = await timed("open", () => tiles());
    const { left: x, top: y } = tilesOver({ x: 2000, y: 1000, w: 0, h: 0 }, ZOOM);
    const found = await timed("tile", () => seen(`${at}/${ZOOM}/${x}/${y}`));
    expect(found.length).toBeGreaterThan(50);
    await timed("far tile", () => seen(`${at}/5/16/16`));
    await timed("change", () =>
      run.editDrawing({ file: PLAN, steps: [{ do: "transform", ids: ["o50"], move: [5, 5] }] }),
    );
    // a quarter of it on a machine of its own; CI's runs many tests at once, and inside workerd a
    // test can't see that it runs there
    const alone = testHost === "node" && !process.env.CI;
    expect(times.open).toBeLessThan(alone ? 1000 : 5000);
  },
  LONG,
);
