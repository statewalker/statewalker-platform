// The labels of a chart's axes: round, as many as there is room for, and no two alike.

import { type ChartData, type ChartSpec, chartData } from "@statewalker/core.sdk/a2ui";
import { expect, test } from "vitest";
import { formats } from "../../src/shell/chart-format.js";
import { type DateUnit, dateTicks, numberTicks, roundedAxis } from "../../src/shell/chart-ticks.js";

const day = (text: string) => Date.parse(text);
const format = (rows: ChartSpec["rows"]) => formats(chartData({ rows }) as ChartData, "en");
const dates = (from: string, to: string, most: number, least?: DateUnit) => {
  const { ticks, unit } = dateTicks(day(from), day(to), most, least);
  return ticks.map(format([{ at: from, n: 1 }]).dates(ticks, unit));
};

test("dates are told by what they are the first of, each once", () => {
  expect(dates("2027-01", "2027-04", 9, "month")).toEqual(["Jan", "Feb", "Mar", "Apr"]);
  expect(dates("2027-01-01", "2027-01-03", 9, "day")).toEqual(["Jan 1", "Jan 2", "Jan 3"]);
  expect(dates("2026-08", "2027-03", 5, "month")).toEqual(["Oct 2026", "Jan 2027"]);
  expect(dates("2022-01-01", "2026-01-01", 8, "day")).toEqual([
    "2022",
    "2023",
    "2024",
    "2025",
    "2026",
  ]);
  expect(dates("2027-01-02T10:00Z", "2027-01-02T12:00Z", 5)).toEqual([
    "10:00 AM",
    "10:30 AM",
    "11:00 AM",
    "11:30 AM",
    "12:00 PM",
  ]);
  expect(dates("1500-01-01", "2020-01-01", 6, "day")).toHaveLength(6);
});

test("of any span, there are some, no more than fit, none alike", () => {
  const from = day("2024-02-29T07:13Z");
  for (let span = 60_000; span < 3e13; span *= 1.7)
    for (const most of [3, 6, 12]) {
      const { ticks, unit } = dateTicks(from, from + span, most);
      const told = ticks.map(format([{ at: "2024-02-29", n: 1 }]).dates(ticks, unit));
      const what = `${span} ms in ${most}: ${told}`;
      expect(new Set(told).size, what).toBe(ticks.length);
      expect(ticks.length, what).toBeLessThanOrEqual(most + 2);
      expect(
        ticks.every((t) => t >= from && t <= from + span),
        what,
      ).toBe(true);
    }
});

test("numbers are round, and whole where the data is", () => {
  expect(numberTicks(2025, 2027, 9, true)).toEqual([2025, 2026, 2027]);
  expect(numberTicks(0, 1, 5)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
  expect(roundedAxis(0, 0, 5).ticks.length).toBeGreaterThan(1);
  expect(roundedAxis(-12, 31, 5)).toEqual({
    domain: [-20, 40],
    ticks: [-20, -10, 0, 10, 20, 30, 40],
  });
});

test("the labels of an axis are told apart, whatever the size of its numbers", () => {
  for (const [from, to] of [
    [1_010_000, 1_040_000],
    [10_000, 10_060],
    [0, 31_000],
    [1e-7, 3e-7],
    [0, 4e-15],
    [0, 7e12],
  ] as const) {
    const { ticks } = roundedAxis(from, to, 5);
    const { axis } = format([
      { a: "x", n: from },
      { a: "y", n: to },
    ]);
    const told = ticks.map(axis(ticks));
    expect(new Set(told).size, told.join("|")).toBe(ticks.length);
  }
  expect(format([{ a: "x", n: 3e-7 }]).value(3e-7)).toBe("0.0000003");
});
