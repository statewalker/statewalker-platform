// shadcn's Progress (statewalker/statewalker-root#880, a job's progress in the Jobs views): a
// progressbar with its value, its indicator moved by the part not done.

import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { Progress } from "../src/index.js";

it("draws a progressbar at its value, marked with its data-slot", () => {
  const { container } = render(<Progress value={40} aria-label="done" />);
  const bar = screen.getByRole("progressbar", { name: "done" });
  expect(bar.getAttribute("data-slot")).toBe("progress");
  expect(bar.getAttribute("aria-valuenow")).toBe("40");
  const indicator = container.querySelector("[data-slot=progress-indicator]") as HTMLElement;
  expect(indicator.style.transform).toBe("translateX(-60%)");
});
