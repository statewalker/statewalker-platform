// When a schedule runs next, and what a manifest says of it, with no clock and no host.

import { expect, test } from "vitest";
import { pageOf, withPage } from "../src/page.js";
import { nextRun, schedulesOf, withSchedule } from "../src/schedules.js";

const at = (iso: string) => Date.parse(iso);
const next = (every: string, now: string, timeZone?: string, due?: string) =>
  new Date(nextRun({ every, timeZone }, at(now), due ? at(due) : undefined)).toISOString();

test("every so often: from when it was due, those missed left out", () => {
  expect(next("15 minutes", "2026-12-30T10:00:00Z")).toBe("2026-12-30T10:15:00.000Z");
  expect(next("every 2 h", "2026-12-30T10:00:01Z", undefined, "2026-12-30T10:00:00Z")).toBe(
    "2026-12-30T12:00:00.000Z",
  );
  // the host was off for a day
  expect(next("15 min", "2026-12-31T10:02:00Z", undefined, "2026-12-30T10:00:00Z")).toBe(
    "2026-12-31T10:15:00.000Z",
  );
  expect(next("1 day", "2026-12-30T10:00:00Z")).toBe("2026-12-31T10:00:00.000Z");
});

test("a cron expression is in its time zone, in summer and in winter", () => {
  const paris = (now: string) => next("0 8 * * *", now, "Europe/Paris");
  // summer time begins on 2027-03-28, and ends on 2027-10-31
  expect(paris("2027-03-26T12:00:00Z")).toBe("2027-03-27T07:00:00.000Z");
  expect(paris("2027-03-27T12:00:00Z")).toBe("2027-03-28T06:00:00.000Z");
  expect(paris("2027-10-29T12:00:00Z")).toBe("2027-10-30T06:00:00.000Z");
  expect(paris("2027-10-30T12:00:00Z")).toBe("2027-10-31T07:00:00.000Z");
  expect(next("0 8 * * *", "2027-07-01T12:00:00Z")).toBe("2027-07-02T08:00:00.000Z");
});

test("an hour that a day lacks is not lost; one that comes twice runs once", () => {
  const runs = (every: string, from: string, count: number) => {
    const all: string[] = [];
    let now = at(from);
    for (let i = 0; i < count; i++) {
      now = nextRun({ every, timeZone: "Europe/Paris" }, now);
      all.push(new Date(now).toISOString().slice(0, 16));
    }
    return all;
  };
  // 02:30 does not exist on 2027-03-28: once that day, near its time
  const spring = runs("30 2 * * *", "2027-03-27T12:00:00Z", 2);
  expect(spring[0]).toMatch(/^2027-03-28T01:/);
  expect(spring[1]).toBe("2027-03-29T00:30");
  // 02:30 comes twice on 2027-10-31
  const autumn = runs("30 2 * * *", "2027-10-30T12:00:00Z", 2);
  expect(autumn[0]).toMatch(/^2027-10-31T0[01]:30/);
  expect(autumn[1]).toBe("2027-11-01T01:30");
});

test("every hour, without a number", () => {
  expect(next("every hour", "2026-12-30T10:00:00Z")).toBe("2026-12-30T11:00:00.000Z");
  expect(() => nextRun({ every: "hour" }, 0)).toThrow(/Write "15 minutes"/);
});

test.each(["", "soon", "0 minutes", "* * * * * *", "61 * * * *"])("%j is no schedule", (every) => {
  expect(() => nextRun({ every }, 0)).toThrow();
});
test("nor is one in a time zone that is none, or one that never comes", () => {
  expect(() => nextRun({ every: "0 8 * * *", timeZone: "Mars/Base" }, 0)).toThrow(/Mars/);
  expect(() => nextRun({ every: "0 0 31 2 *" }, 0)).toThrow(/never/);
});

test("a manifest's schedules are read and changed, and nothing else of it", () => {
  const http = { file: "main.ts", on: "http" };
  const one = { file: "a.ts", every: "1 hour" };
  const manifest = {
    name: "tools",
    scripts: {
      deploy: "hand",
      triggers: [{ ...one, on: "schedule" }, http, "?", { on: "schedule" }],
    },
  };
  expect(schedulesOf(manifest)).toEqual([one]);
  expect(schedulesOf(undefined)).toEqual([]);
  expect(schedulesOf({ scripts: { triggers: "none" } })).toEqual([]);
  const two = { file: "a.ts", every: "0 8 * * *", timeZone: "Europe/Paris" };
  const changed = withSchedule(manifest, "a.ts", two);
  expect(schedulesOf(changed)).toEqual([two]);
  expect(changed).toMatchObject({ name: "tools", scripts: { deploy: "hand" } });
  expect(pageOf(changed)).toBe("main.ts");
  expect(pageOf(undefined)).toBeUndefined();
  expect(pageOf(withPage(changed, "b.tsx"))).toBe("b.tsx");
  expect(withPage(changed, undefined).scripts).toEqual({
    deploy: "hand",
    triggers: [{ ...two, on: "schedule" }, { on: "schedule" }],
  });
  const without = withSchedule(changed, "a.ts", undefined);
  expect(without.scripts).toMatchObject({ triggers: [http, { on: "schedule" }] });
});
