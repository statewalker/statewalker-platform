// A chart whose drawing can't be loaded (a new version is out, the network is gone): its table.

import type { ComponentProps } from "@statewalker/webrun-views-react";
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { Chart } from "../../src/shell/chart.js";

vi.mock("../../src/shell/chart-plot.js", () => {
  throw new Error("gone");
});

it("shows the table, with nothing to switch to", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const spec = { rows: [{ room: "Kitchen", cost: 40 }] };
  render(<Chart {...({ props: { spec } } as never as ComponentProps)} />);
  expect(await screen.findByRole("cell", { name: "Kitchen" })).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});
