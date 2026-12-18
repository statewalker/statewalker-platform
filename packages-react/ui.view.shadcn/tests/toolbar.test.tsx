// Toolbar: the WAI-ARIA toolbar pattern on the kit's Button, Toggle, ToggleGroup and Separator
// (statewalker-platform#208): one tab stop, arrow keys between the items, groups and separators
// that hide where the row wraps, and a data-slot on every part.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import {
  Toggle,
  ToggleGroup,
  ToggleGroupItem,
  Toolbar,
  ToolbarButton,
  ToolbarGroup,
  ToolbarSeparator,
  ToolbarToggle,
  ToolbarToggleGroup,
  ToolbarToggleItem,
} from "../src/index.js";

afterEach(cleanup);

const slots = (root: HTMLElement) =>
  [...root.querySelectorAll("[data-slot]")].map((e) => e.getAttribute("data-slot"));

function Sample({ onUndo }: { onUndo?: () => void }) {
  return (
    <Toolbar aria-label="Formatting">
      <ToolbarGroup>
        <ToolbarButton aria-label="Undo" onClick={onUndo}>
          U
        </ToolbarButton>
        <ToolbarToggle aria-label="Bold" pressed>
          B
        </ToolbarToggle>
      </ToolbarGroup>
      <ToolbarSeparator />
      <ToolbarToggleGroup type="single" defaultValue="left" aria-label="Align">
        <ToolbarToggleItem value="left" aria-label="Left">
          L
        </ToolbarToggleItem>
        <ToolbarToggleItem value="right" aria-label="Right">
          R
        </ToolbarToggleItem>
      </ToolbarToggleGroup>
    </Toolbar>
  );
}

it("is a toolbar with its label and orientation, its parts marked by data-slot", () => {
  const { container } = render(<Sample />);
  const bar = screen.getByRole("toolbar", { name: "Formatting" });
  expect(bar.getAttribute("aria-orientation")).toBe("horizontal");
  expect(slots(container)).toEqual([
    "toolbar",
    "toolbar-group",
    "toolbar-button",
    "toolbar-toggle",
    "toolbar-separator",
    "toolbar-toggle-group",
    "toolbar-toggle-item",
    "toolbar-toggle-item",
  ]);
  expect(screen.getByRole("radiogroup", { name: "Align" })).toBeTruthy();
  const separator = container.querySelector("[data-slot=toolbar-separator]");
  expect(separator?.getAttribute("role")).toBe("separator");
  expect(separator?.getAttribute("aria-orientation")).toBe("vertical");
});

it("shows toggles' state with aria-pressed and the toggle group's with aria-checked", () => {
  render(<Sample />);
  expect(screen.getByRole("button", { name: "Bold" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("radio", { name: "Left" }).getAttribute("aria-checked")).toBe("true");
  expect(screen.getByRole("radio", { name: "Right" }).getAttribute("aria-checked")).toBe("false");
});

// Radix moves the focus in a timeout after the key
const press = async (el: HTMLElement, key: string) => {
  fireEvent.keyDown(el, { key });
  await act(() => new Promise((done) => setTimeout(done, 0)));
};

it("has one tab stop and moves between its items with the arrow keys, Home and End", async () => {
  render(<Sample />);
  const undo = screen.getByRole("button", { name: "Undo" });
  const bold = screen.getByRole("button", { name: "Bold" });
  const left = screen.getByRole("radio", { name: "Left" });
  const right = screen.getByRole("radio", { name: "Right" });
  const bar = screen.getByRole("toolbar");
  // the items' one tab stop; Tab reaching the toolbar itself goes on to it
  const tabStops = () =>
    [undo, bold, left, right].filter((e) => e.getAttribute("tabindex") === "0");
  expect(tabStops()).toEqual([]);
  act(() => bar.focus());
  expect(document.activeElement).toBe(undo);
  expect(tabStops()).toEqual([undo]);

  await press(undo, "ArrowRight");
  expect(document.activeElement).toBe(bold);
  await press(bold, "ArrowRight");
  expect(document.activeElement).toBe(left);
  await press(left, "End");
  expect(document.activeElement).toBe(right);
  await press(right, "ArrowLeft");
  expect(document.activeElement).toBe(left);
  await press(left, "Home");
  expect(document.activeElement).toBe(undo);
  // the item last focused is the tab stop
  act(() => bold.focus());
  expect(tabStops()).toEqual([bold]);
});

it("runs a button's click", () => {
  let undone = 0;
  render(<Sample onUndo={() => undone++} />);
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  expect(undone).toBe(1);
});

it("hides a separator where the row wraps (at the end or the start of a line)", async () => {
  const { container } = render(
    <Toolbar aria-label="Wrap">
      <ToolbarButton>A</ToolbarButton>
      <ToolbarSeparator />
      <ToolbarButton>B</ToolbarButton>
      <ToolbarSeparator />
      <ToolbarButton>C</ToolbarButton>
    </Toolbar>,
  );
  const [a, s1, b, s2, c] = [...container.querySelectorAll("[data-slot=toolbar] > *")] as [
    HTMLElement,
    HTMLElement,
    HTMLElement,
    HTMLElement,
    HTMLElement,
  ];
  const line = (el: HTMLElement, top: number) => {
    el.getBoundingClientRect = () => ({ top, bottom: top + 20, height: 20 }) as DOMRect;
  };
  // A | B on the first line; the second separator ends it, C wraps to the next
  line(a, 0);
  line(s1, 0);
  line(b, 0);
  line(s2, 0);
  line(c, 30);
  await act(async () => {
    window.dispatchEvent(new Event("resize"));
  });
  expect(s1.hasAttribute("data-wrapped")).toBe(false);
  expect(s2.hasAttribute("data-wrapped")).toBe(true);
  // all on one line again
  line(c, 0);
  await act(async () => {
    window.dispatchEvent(new Event("resize"));
  });
  expect(s2.hasAttribute("data-wrapped")).toBe(false);
});

it("provides shadcn's Toggle and ToggleGroup with their data-slot", () => {
  const { container } = render(
    <div>
      <Toggle aria-label="Italic">I</Toggle>
      <ToggleGroup type="multiple" aria-label="Marks">
        <ToggleGroupItem value="b" aria-label="b">
          b
        </ToggleGroupItem>
      </ToggleGroup>
    </div>,
  );
  expect(slots(container)).toEqual(["toggle", "toggle-group", "toggle-group-item"]);
  const italic = screen.getByRole("button", { name: "Italic" });
  expect(italic.getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(italic);
  expect(italic.getAttribute("aria-pressed")).toBe("true");
});
