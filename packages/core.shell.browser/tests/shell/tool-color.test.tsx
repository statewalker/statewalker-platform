// A tool whose value is a color: its well shows it, and a color chosen is taken once.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ColorValue, hexOf } from "../../src/shell/tool-color.js";

afterEach(cleanup);

it("reads a color as the browser's choice of one wants it", () => {
  expect(hexOf("#7AA6d8")).toBe("#7aa6d8");
  expect(hexOf(" #abc ")).toBe("#aabbcc");
  for (const none of ["none", "transparent", "", "url(#sky)"]) expect(hexOf(none)).toBeUndefined();
});

it("takes the color chosen, not each one on the way, and shows what it is given", () => {
  const set = vi.fn();
  const of = (is: string, enabled = true) => (
    <ColorValue title="Fill" enabled={enabled} value={{ type: "color", is, set }} />
  );
  const { rerender } = render(of("#aabbcc"));
  const well = screen.getByLabelText<HTMLInputElement>("Fill");
  expect(well.value).toBe("#aabbcc");
  fireEvent.input(well, { target: { value: "#ff0000" } });
  expect(set).not.toHaveBeenCalled();
  fireEvent(well, new Event("change", { bubbles: true }));
  expect(set).toHaveBeenCalledTimes(1);
  expect(set).toHaveBeenCalledWith("#ff0000");
  rerender(of("none", false));
  expect(document.querySelector("[data-color]")?.getAttribute("data-color")).toBe("none");
  expect(well.disabled).toBe(true);
});
