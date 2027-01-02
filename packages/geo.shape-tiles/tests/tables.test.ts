// The tables of a file over a real SQLite, and a file that two fragments write.

import { DatabaseSync } from "node:sqlite";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, test } from "vitest";
import {
  type Instance,
  ShapeTables,
  stampOf,
  turnsOf,
  writeFrom,
  writeLast,
} from "../src/index.js";

/** A file's tables as an instance holds them, and its alarm. */
function tables() {
  const db = new DatabaseSync(":memory:");
  const state = new Map<string, unknown>([["rev", 0]]);
  const its = { alarm: false };
  const exec = (query: string, ...values: unknown[]) => ({
    toArray: () => db.prepare(query).all(...(values as never[])),
  });
  const ctx = {
    storage: { sql: { exec } },
    state: {
      get: (key: string) => state.get(key),
      put: (key: string, value: unknown) => void state.set(key, value),
    },
    alarm: {
      set: () => {
        its.alarm = true;
      },
    },
  };
  const shapes = new ShapeTables(ctx as never, { world: true });
  const give = (bytes: Uint8Array, piece = bytes.length) => {
    shapes.begin();
    for (let at = 0; at < bytes.length; at += piece) shapes.more(bytes.slice(at, at + piece), at);
    shapes.end("1-1");
  };
  return { shapes, its, give, db };
}
const encoded = (text: string) => new TextEncoder().encode(text);
const point = (x: number, y: number, properties: object = {}) =>
  JSON.stringify({ type: "Feature", properties, geometry: { type: "Point", coordinates: [x, y] } });
const collection = (...features: string[]) =>
  `{"type":"FeatureCollection","features":[${features.join(",")}]}`;

test("tiles of many properties come to an end, whoever asks for how many of them", async () => {
  const { shapes, its, give, db } = tables();
  give(
    encoded(
      collection(
        ...Array.from({ length: 6000 }, (_, i) =>
          point((i % 100) * 0.9, Math.floor(i / 100) * 0.9),
        ),
      ),
    ),
  );
  for (let i = 0; i < 12; i++) await shapes.tile({ z: 0, x: 0, y: 0 }, `none/${i}`);
  let rounds = 0;
  for (; its.alarm && rounds < 300; rounds++) {
    its.alarm = false;
    await shapes.woken(Date.now() + 200);
  }
  expect(rounds).toBeLessThan(300);
  expect(db.prepare("SELECT * FROM rough").all()).toEqual([]);
  // those asked for last are kept, whole
  expect(
    db
      .prepare("SELECT name FROM asked ORDER BY used")
      .all()
      .map(({ name }) => name),
  ).toEqual(Array.from({ length: 8 }, (_, i) => `none/${i + 4}`));
}, 60_000);

test("a shape that is too long for an instance, and letters that would be lost, are said", () => {
  const { give } = tables();
  const long = collection(point(1, 2), point(3, 4, { text: "x".repeat(2_000_000) }));
  for (const piece of [300_000, 4_000_000])
    expect(() => give(encoded(long), piece)).toThrow(/over 1.9 MB/);
  // many that are short are no long one
  give(
    encoded(
      collection(...Array.from({ length: 30 }, () => point(1, 2, { t: "x".repeat(99_999) }))),
    ),
  );
  const latin = Uint8Array.from(collection(point(1, 2, { name: "Orl\u00e9ans" })), (c) =>
    c.charCodeAt(0),
  );
  expect(() => give(latin)).toThrow(/UTF-8/);
});

/** An instance that holds a text. */
const holding = (text: string) => {
  const told: string[] = [];
  const instance = {
    page: async () => ({ text, edits: 1 }),
    filed: async (_: number, stamp: string) => void told.push(stamp),
    toWrite: async () => text.length,
  } as unknown as Instance & { toWrite(): Promise<number> };
  return { instance, told };
};
const read = async (files: MemFilesApi, path: string) => {
  let text = "";
  for await (const chunk of files.read(path)) text += new TextDecoder().decode(chunk);
  return text;
};

test("of two that write a file at once one is told that it is not its own any more", async () => {
  const workspace = {};
  const content = { files: new MemFilesApi(), path: "/a.geojson" };
  await content.files.write(content.path, [encoded("old")]);
  const was = (await stampOf(content))?.stamp as string;
  const [a, b] = [holding("first, long"), holding("second")];
  const wrote = await Promise.all(
    [a, b].map(({ instance }, i) =>
      turnsOf(workspace).take("a", () => writeFrom(instance, content, was, () => {}, `f${i}`)),
    ),
  );
  expect(wrote).toEqual([true, false]);
  expect([a.told.length, b.told.length]).toEqual([1, 0]);
  expect(await read(content.files, content.path)).toBe("first, long");
});

test("what two fragments did not write yet is all in the file before their instances go", async () => {
  const content = { files: new MemFilesApi(), path: "/a.json" };
  const text = collection(point(1, 2, { a: 0 }), point(3, 4, { b: 0 }));
  await content.files.write(content.path, [encoded(text)]);
  // the same length as before, or another
  for (const now of [1, 1000]) {
    const both = [1, 2].map((id) => {
      const { shapes, give } = tables();
      give(encoded(text));
      const before = shapes.text(id) as string;
      shapes.whole(() =>
        shapes.change("me", [{ id, before, after: before.replace(":0}", `:${now}}`) }]),
      );
      return {
        begin: async () => shapes.begin(),
        more: async (_: string, bytes: Uint8Array, at: number) => shapes.more(bytes, at),
        end: async (stamp: string) => shapes.end(stamp),
        wrong: async () => {},
        page: async (from?: number) => shapes.page(from),
        filed: async (edits: number, stamp: string) => shapes.filed(edits, stamp),
        toWrite: async () => shapes.toWrite,
      };
    });
    await content.files.write(content.path, [encoded(text)]);
    for (const [i, instance] of both.entries()) {
      await writeLast(instance, content, () => {}, `f${i}`);
      expect(await instance.toWrite()).toBe(0);
    }
    const { features } = JSON.parse(await read(content.files, content.path));
    expect(features.map((its: { properties: object }) => its.properties)).toEqual([
      { a: now },
      { b: now },
    ]);
  }
});

test("tiles made while a file is read again are made anew once all of it is here", async () => {
  const file = encoded(
    collection(
      ...Array.from({ length: 20_000 }, (_, i) =>
        point((i % 200) * 0.8 - 80, (Math.floor(i / 200) % 100) * 0.8 - 40, { n: i }),
      ),
    ),
  );
  const world = { z: 0, x: 0, y: 0 };
  const drained = async ({ shapes, its }: ReturnType<typeof tables>) => {
    for (let n = 0; its.alarm && n < 500; n++) {
      its.alarm = false;
      await shapes.woken(Date.now() + 500);
    }
    return (await shapes.tile(world))?.length;
  };
  const once = tables();
  once.give(file);
  const whole = await drained(once);
  for (const how of ["the alarm", "a page"]) {
    const again = tables();
    again.give(file);
    await again.shapes.woken(Date.now() - 1);
    const half = file.length >> 1;
    again.shapes.begin();
    again.shapes.more(file.slice(0, half), 0);
    if (how === "the alarm")
      for (let n = 0; n < 20; n++) await again.shapes.woken(Date.now() + 500);
    else await again.shapes.tile(world);
    again.shapes.more(file.slice(half), half);
    again.shapes.end("2-2");
    expect(await drained(again), how).toBe(whole);
  }
}, 30_000);
