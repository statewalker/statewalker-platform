// The server part's memory: files that come slowly are read whole, by whoever asks for them.

import { expect, test } from "vitest";
import { nodeDuckDb } from "../src/engine/node.js";
import { useDuckDb } from "../src/engine/parts.js";
import { methods } from "../src/server.js";

const ctx = { storage: {} } as never;
const LIMITS = { rows: 10, size: 1000, time: 10_000 };
const pause = (ms: number) => new Promise((next) => setTimeout(next, ms));
const FILE = new TextEncoder().encode(`n\n${"1\n".repeat(1000)}`);
const files = [{ name: "a.csv", size: FILE.length }];

/** Asks for the sum, bringing the file in ten parts when it is to come. */
async function asks(key: string): Promise<unknown> {
  const state = await methods.open(ctx, key, files);
  if (typeof state === "object")
    for (let at = 0; at < FILE.length; at += 201) {
      await pause(5);
      methods.put(ctx, key, state.missing, 0, FILE.subarray(at, at + 201));
    }
  const got = await methods.query(ctx, key, "alice", "select sum(n), count(*) from a", LIMITS);
  return typeof got === "object" && "rows" in got ? got.rows : got;
}

test("two questions while a file comes: both see all of it, and it comes once", async () => {
  useDuckDb(nodeDuckDb);
  const first = asks("k");
  await pause(20);
  expect(await methods.query(ctx, "k", "alice", "select 1", LIMITS)).toBe("gone");
  expect(await Promise.all([first, asks("k"), asks("k")])).toEqual([
    [[1000, 1000]],
    [[1000, 1000]],
    [[1000, 1000]],
  ]);
});

test("a load that fails is given up, and the next asker brings the file", async () => {
  const state = await methods.open(ctx, "f", files);
  const load = (state as { missing: number }).missing;
  const next = asks("f");
  methods.put(ctx, "f", load, 0, FILE.subarray(0, 100));
  methods.forget(ctx, "f", load);
  expect(await next).toEqual([[1000, 1000]]);
  // what still comes of the first is not taken
  expect(methods.put(ctx, "f", load, 0, FILE.subarray(100))).toBe("gone");
});
