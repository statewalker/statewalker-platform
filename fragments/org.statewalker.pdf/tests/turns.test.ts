// PDFs are read one at a time, in the order they came, and no one's hold up the others for long.

import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { inTurn } from "../src/turns.js";

beforeEach(() => void vi.useFakeTimers({ now: Date.now() + 1e9 }));
afterEach(() => void vi.useRealTimers());

const LIMITS = { time: 1000, all: 3, each: 2 };
const after = (ms: number, value: string, log: string[]) => async () => {
  log.push(`${value} starts`);
  await new Promise((next) => setTimeout(next, ms));
  log.push(`${value} ends`);
  return value;
};

test("one at a time, first come, first served; also after one that failed", async () => {
  const log: string[] = [];
  const failed = inTurn("a", 500, () => Promise.reject(new Error("no")), LIMITS);
  await expect(failed).rejects.toThrow("no");
  const all = Promise.all([
    inTurn("a", 500, after(100, "one", log), LIMITS),
    inTurn("a", 500, after(100, "two", log), LIMITS),
    inTurn("b", 500, after(100, "three", log), LIMITS),
  ]);
  await vi.advanceTimersByTimeAsync(1000);
  expect(await all).toEqual(["one", "two", "three"]);
  expect(log).toEqual(["one", "two", "three"].flatMap((n) => [`${n} starts`, `${n} ends`]));
});

test("too many of one owner, or in all, are refused at once", async () => {
  const work = () => new Promise<string>((next) => setTimeout(() => next("read"), 100));
  const a = [1, 2, 3, 4].map(() => inTurn("a", 500, work, LIMITS));
  const b = [1, 2].map(() => inTurn("b", 500, work, LIMITS));
  expect(await a[3]).toBeUndefined();
  expect(await b[1]).toBeUndefined();
  await vi.advanceTimersByTimeAsync(1000);
  expect(await Promise.all([...a.slice(0, 3), b[0]])).toEqual(["read", "read", "read", "read"]);
});

test("a call that never ends holds its turn for its time only, and a wait ends", async () => {
  const never = () => new Promise<string>(() => {});
  void inTurn("a", 500, never, LIMITS);
  const next = inTurn("b", 5000, async () => "read", LIMITS);
  await vi.advanceTimersByTimeAsync(600);
  expect(await next).toBe("read");
  void inTurn("a", 5000, never, LIMITS);
  const late = inTurn("b", 500, async () => "read", LIMITS);
  await vi.advanceTimersByTimeAsync(1100);
  expect(await late).toBeUndefined();
});
