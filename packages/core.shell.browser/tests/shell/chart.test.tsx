// The page's `Chart`: its marks and names, what the arrows and the pointer tell, its table, and what
// it says in the page's language.

import type { ChartSpec } from "@statewalker/core.sdk/a2ui";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Chart } from "../../src/shell/chart.js";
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
