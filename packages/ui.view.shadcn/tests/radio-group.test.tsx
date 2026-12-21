// RadioGroup (statewalker-platform#204): shadcn's, marked with data-slot.

import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { RadioGroup, RadioGroupItem } from "../src/index.js";

it("RadioGroup is a radiogroup whose items pick one value", () => {
  let picked = "";
  render(
    <RadioGroup aria-label="Mode" defaultValue="read" onValueChange={(v) => (picked = v)}>
      <RadioGroupItem value="read" aria-label="Read" />
      <RadioGroupItem value="write" aria-label="Write" />
    </RadioGroup>,
  );
  const group = screen.getByRole("radiogroup", { name: "Mode" });
  expect(group.getAttribute("data-slot")).toBe("radio-group");
  const write = screen.getByRole("radio", { name: "Write" });
  expect(write.getAttribute("data-slot")).toBe("radio-group-item");
  fireEvent.click(write);
  expect(picked).toBe("write");
});
