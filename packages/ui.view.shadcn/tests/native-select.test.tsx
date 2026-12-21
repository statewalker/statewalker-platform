// NativeSelect (statewalker-platform#207): shadcn's styled native select, marked with data-slot.

import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { NativeSelect, NativeSelectOption } from "../src/index.js";

it("NativeSelect is a styled native select, its options picked by value", () => {
  let value = "";
  render(
    <NativeSelect aria-label="Kind" defaultValue="a" onChange={(e) => (value = e.target.value)}>
      <NativeSelectOption value="a">A</NativeSelectOption>
      <NativeSelectOption value="b">B</NativeSelectOption>
    </NativeSelect>,
  );
  const select = screen.getByRole("combobox", { name: "Kind" }) as HTMLSelectElement;
  expect(select.tagName).toBe("SELECT");
  expect(select.getAttribute("data-slot")).toBe("native-select");
  fireEvent.change(select, { target: { value: "b" } });
  expect(value).toBe("b");
});
