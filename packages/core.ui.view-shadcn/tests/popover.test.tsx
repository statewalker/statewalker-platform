// Popover: a box its button opens, closed by Escape.

import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { Popover, PopoverContent, PopoverTrigger } from "../src/index.js";

it("opens its box from its button, and closes it with Escape", () => {
  render(
    <Popover>
      <PopoverTrigger>More</PopoverTrigger>
      <PopoverContent aria-label="Details">Some details</PopoverContent>
    </Popover>,
  );
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "More" }));
  expect(screen.getByRole("dialog", { name: "Details" }).textContent).toBe("Some details");
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
});
