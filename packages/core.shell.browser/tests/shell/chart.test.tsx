// The page's `Chart`: its marks and names, what the arrows and the pointer tell, its table, and what
// it says in the page's language.

import { type ChartData, type ChartSpec, chartData } from "@statewalker/core.sdk/a2ui";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Chart } from "../../src/shell/chart.js";
import { formats } from "../../src/shell/chart-format.js";
import { draw as plot } from "../../src/shell/chart-plot.js";
import { PageTexts } from "../../src/shell/workbench.js";

beforeEach(() => {
  // jsdom lays nothing out
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private told: (entries: object[]) => void) {}
      observe() {
        this.told([{ contentRect: { width: 600 } }]);
      }
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const draw = async (spec: ChartSpec, locale = "en") => {
  const { container } = render(
    <PageTexts.Provider value={{ locale, texts: {} }}>
      <Chart {...({ props: { spec } } as never as ComponentProps)} />
    </PageTexts.Provider>,
  );
  await waitFor(() => expect(container.querySelector("[role=slider] svg")).toBeTruthy(), {
    timeout: 5000,
  });
  return container.querySelector("[role=slider] svg") as SVGElement;
};
const colors = (svg: Element, attribute: string) => [
  ...new Set(
    [...svg.querySelectorAll(`[${attribute}^="var(--chart"]`)].map((e) =>
      e.getAttribute(attribute),
    ),
  ),
];
const COSTS = [
  { month: "2027-01", room: "Kitchen", cost: 1200.5 },
  { month: "2027-01", room: "Bath", cost: 25 },
  { month: "2027-02", room: "Kitchen", cost: 60 },
];

it("draws bars for names, with no names of series for one", async () => {
  const svg = await draw({ rows: COSTS, x: "room", title: "Costs" });
  expect(colors(svg, "fill")).toEqual(["var(--chart-1)"]);
  expect(svg.textContent).toContain("Kitchen");
  expect(screen.getByRole("figure", { name: "Costs" })).toBeTruthy();
  expect(screen.queryByRole("list")).toBeNull();
});

it("draws a line for each series, named over them; the arrows tell the numbers", async () => {
  const svg = await draw({ rows: COSTS, x: "month", by: "room" }, "de");
  expect(colors(svg, "stroke")).toEqual(["var(--chart-1)", "var(--chart-2)"]);
  expect(screen.getAllByRole("listitem").map((e) => e.textContent)).toEqual(["Kitchen", "Bath"]);
  const chart = screen.getByRole("slider");
  fireEvent.keyDown(chart, { key: "ArrowRight" });
  expect(chart.getAttribute("aria-valuetext")).toBe("Januar 2027, Kitchen: 1.200,5, Bath: 25");
  fireEvent.keyDown(chart, { key: "ArrowRight" });
  fireEvent.keyDown(chart, { key: "ArrowRight" });
  expect(chart.getAttribute("aria-valuetext")).toBe("Februar 2027, Kitchen: 60");
  fireEvent.keyDown(chart, { key: "Escape" });
  expect(chart.getAttribute("aria-valuetext")).toBe("");
});

it("tells what is nearest to the pointer", async () => {
  await draw({ rows: COSTS, x: "month", by: "room", kind: "area" });
  const chart = screen.getByRole("slider");
  fireEvent.pointerMove(chart, { clientX: 590, clientY: 20 });
  expect(chart.getAttribute("aria-valuetext")).toMatch(/^February 2027/);
  fireEvent.pointerLeave(chart);
  expect(chart.getAttribute("aria-valuetext")).toBe("");
});

it.each(["bar", "line", "area", "dot"] as const)(
  "draws %s with negative numbers, in a stack too",
  async (kind) => {
    const rows = [
      { a: "x", b: -2, c: 3 },
      { a: "y", b: 4, c: -1 },
    ];
    const svg = await draw({ rows, y: ["b", "c"], kind, stack: true });
    expect(svg.outerHTML).not.toContain("NaN");
  },
);

it("draws dots of one name at one place, and thousands of them", async () => {
  const names = await draw({ rows: COSTS, x: "room", y: "cost", kind: "dot" });
  expect(names.textContent?.match(/Kitchen/g)).toHaveLength(1);
  cleanup();
  const ys = ["a", "b", "c", "d", "e", "f", "g", "h"];
  const rows = Array.from({ length: 2500 }, (_, i) => ({
    x: i,
    ...Object.fromEntries(ys.map((y, n) => [y, i * n])),
  }));
  expect((await draw({ rows, y: ys, kind: "dot" })).outerHTML).not.toContain("NaN");
}, 30_000);

it("keeps what a finger touched", async () => {
  await draw({ rows: COSTS, x: "month", by: "room" });
  const chart = screen.getByRole("slider");
  fireEvent.pointerDown(chart, { clientX: 590, clientY: 20, pointerType: "touch" });
  fireEvent.pointerLeave(chart, { pointerType: "touch" });
  expect(chart.getAttribute("aria-valuetext")).toMatch(/^February 2027/);
});

it("shows its rows as a table, and that alone when there is nothing to draw", async () => {
  await draw({ rows: COSTS, x: "month", by: "room" });
  fireEvent.click(screen.getByRole("button", { name: "Table" }));
  expect(screen.getAllByRole("row")).toHaveLength(4);
  fireEvent.click(screen.getByRole("button", { name: "Chart" }));
  expect(screen.queryByRole("table")).toBeNull();
  cleanup();
  render(<Chart {...({ props: { spec: { rows: [{ a: "x" }] } } } as never as ComponentProps)} />);
  expect(screen.getByRole("table")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});

it("shows every column it draws in its table, and further rows when asked", async () => {
  const ys = ["a", "b", "c", "d", "e", "f", "g", "h"];
  const rows = Array.from({ length: 60 }, (_, i) => ({
    at: i,
    ...Object.fromEntries(ys.map((y) => [y, i])),
  }));
  await draw({ rows, y: ys });
  fireEvent.click(screen.getByRole("button", { name: "Table" }));
  expect(screen.getAllByRole("columnheader")).toHaveLength(9);
  expect(screen.getAllByRole("row")).toHaveLength(51);
  fireEvent.click(screen.getByRole("button", { name: "+ 10" }));
  expect(screen.getAllByRole("row")).toHaveLength(61);
});

it("keeps the bars of a place in its band, and a series on its side of zero", async () => {
  const spec = (s: object) => chartData({ ...s } as ChartSpec) as ChartData;
  const at = (data: ChartData) => plot(data, { width: 640, format: formats(data, "en") }).stops;
  const months = Array.from(
    { length: 36 },
    (_, i) => `${2024 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`,
  );
  const many = at(
    spec({
      rows: months.flatMap((m) =>
        ["a", "b", "c", "d", "e", "f", "g", "h"].map((s) => ({ m, s, n: 1 })),
      ),
      by: "s",
      kind: "bar",
    }),
  );
  many.slice(1).forEach((stop, i) => {
    expect(many[i]?.shown.at(-1)?.x).toBeLessThan(stop.shown[0]?.x as number);
  });
  const area = plot(
    spec({
      rows: [
        { at: 1, b: 5, c: -2 },
        { at: 2, b: 5, c: "" },
        { at: 3, b: 5, c: -2 },
      ],
      y: ["b", "c"],
      kind: "area",
    }),
    { width: 640, format: formats(spec({ rows: [{ at: 1, b: 1 }] }), "en") },
  );
  const line = area.svg.querySelector(
    '[stroke="var(--chart-2)"] path, path[stroke="var(--chart-2)"]',
  );
  const heights = [...(line?.getAttribute("d") ?? "").matchAll(/,([\d.]+)/g)].map((m) =>
    Number(m[1]),
  );
  expect(heights).toHaveLength(3);
  expect(heights[1]).toBeLessThan(heights[0] as number);
  // zero, under the five of the other series
  expect(heights[1]).toBeGreaterThan(area.stops[0]?.shown[0]?.y as number);
});

it("draws the largest and smallest numbers with as many labels as there is room for", async () => {
  const at = ["2017-01-01 10:00", "2027-01-01 10:00"];
  for (const [a, b] of [
    [1, 1e100],
    [-1e100, 1e100],
    [0, 1e-100],
    [1, 1 + Number.EPSILON],
  ] as const) {
    const svg = await draw({ rows: [a, b].map((y, i) => ({ at: at[i], y })) });
    expect(svg.querySelectorAll("text").length).toBeLessThan(40);
    expect(svg.outerHTML).not.toMatch(/NaN|Infinity/);
  }
});
