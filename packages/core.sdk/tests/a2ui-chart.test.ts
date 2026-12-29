// What a chart draws of its rows: the types of its columns, its series, and why some can't be drawn.

import { expect, test } from "vitest";
import { type ChartData, type ChartSpec, chart, chartData } from "../src/a2ui.js";

const read = (spec: ChartSpec) => chartData(spec) as ChartData;
const COSTS = [
  { room: "Kitchen", month: "2027-02", cost: "60", note: "" },
  { room: "Kitchen", month: "2027-01", cost: "40", note: "a" },
  { room: "Bath", month: "2027-01", cost: 25, note: "b" },
  { room: "Bath", month: "2027-01", cost: "", note: "" },
];

test("names get bars, in their order, and the numbers of one name are added up", () => {
  expect(read({ rows: COSTS })).toMatchObject({
    kind: "bar",
    type: "text",
    x: "room",
    y: "cost",
    series: ["cost"],
    xs: ["Kitchen", "Bath"],
    values: [[100, 25]],
  });
});

test("dates get a line, from the first on; a column's values are the series", () => {
  const months = [Date.UTC(2027, 0), Date.UTC(2027, 1)];
  expect(read({ rows: COSTS, x: "month", by: "room" })).toMatchObject({
    kind: "line",
    type: "date",
    y: "cost",
    series: ["Kitchen", "Bath"],
    xs: months,
    values: [
      [40, 60],
      [25, undefined],
    ],
  });
});

test("a time with no zone is told as it is written", () => {
  const rows = [{ at: "2027-01-02 10:30", n: 1 }];
  expect(read({ rows }).xs).toEqual([Date.UTC(2027, 0, 2, 10, 30)]);
});

test("several columns are series; with `by`, of each of its values", () => {
  const rows = [{ of: "a", at: 1, x: 2, y: 3 }];
  expect(read({ rows, x: "at", y: ["x", "y"] })).toMatchObject({ y: "", series: ["x", "y"] });
  expect(read({ rows, x: "at", y: ["x", "y"], by: "of" }).series).toEqual(["a · x", "a · y"]);
});

test("a decimal comma is one, where it can't part thousands", () => {
  const rows = (...n: string[]) => n.map((v, i) => ({ i: `r${i}`, v }));
  expect(read({ rows: rows("1,5", "2,25", "3") }).values).toEqual([[1.5, 2.25, 3]]);
  expect(chartData({ rows: rows("1,234", "2,500"), y: "v" })).toEqual({
    problem: "no-numbers",
    column: "v",
  });
});

test("rows with no series of their own are one", () => {
  const rows = [
    { at: 1, of: "", n: 1 },
    { at: 1, of: "a", n: 2 },
  ];
  expect(read({ rows, by: "of" }).series).toEqual(["–", "a"]);
});

test("dots keep every row", () => {
  const rows = [
    { a: 1, b: 2 },
    { a: 1, b: 3 },
  ];
  expect(read({ rows, kind: "dot" })).toMatchObject({ xs: [1, 1], values: [[2, 3]] });
});

test("a number no axis can hold is none, and one next to nothing is 0", () => {
  for (const n of ["1e999", "-1e999", "1e308"])
    expect(chartData({ rows: [{ a: "x", n }], y: "n" })).toEqual({
      problem: "no-numbers",
      column: "n",
    });
  expect(read({ rows: [{ a: "x", n: "5e-324" }] }).values).toEqual([[0]]);
});

test("what can't be drawn says why", () => {
  expect(chartData({ rows: [] })).toEqual({ problem: "no-rows" });
  expect(chartData({ rows: COSTS, y: "price" })).toEqual({ problem: "no-column", column: "price" });
  expect(chartData({ rows: COSTS, y: "note" })).toEqual({ problem: "no-numbers", column: "note" });
  expect(chartData({ rows: [{ a: "x", b: "y" }] })).toEqual({ problem: "no-numbers" });
  const many = Array.from({ length: 9 }, (_, i) => ({ at: 1, of: `s${i}`, n: i }));
  expect(chartData({ rows: many, by: "of" })).toEqual({ problem: "too-many-series", column: "of" });
});

test("the component names the chart's rows and columns by a value of the view's data", () => {
  expect(chart("c", { "@path": "/costs" })).toEqual({
    id: "c",
    component: "Chart",
    spec: { "@path": "/costs" },
  });
});
