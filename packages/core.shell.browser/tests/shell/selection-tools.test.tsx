// The tools beside what is selected: in a text behind a handle, clear of the paragraph; on a canvas
// beside the shape.

import type { EditorTool, SelectionPlace } from "@statewalker/core.sdk/client";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { beside, SelectionTools } from "../../src/shell/selection-tools.js";
import { Selections } from "../../src/shell/selections.js";
import { Tools } from "../../src/shell/tools.js";

afterEach(cleanup);

const tool = (id: string, more: Partial<EditorTool> = {}): EditorTool => ({
  id,
  label: id,
  run: vi.fn(),
  ...more,
});
/** A frame drawn: where the selection is has been measured. */
const drawn = () =>
  act(
    () =>
      new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );

async function shown(kind: SelectionPlace["kind"], tools: EditorTool[], fixed = false) {
  const all = new Tools();
  const places = new Selections();
  const within = document.createElement("div");
  within.getBoundingClientRect = () => new DOMRect(100, 50, 600, 400);
  const focus = vi.fn();
  const place = (at: DOMRect | undefined): SelectionPlace => ({
    kind,
    within,
    rect: () => at,
    focus,
  });
  render(
    <>
      <textarea aria-label="text" />
      <SelectionTools panelId="doc" tools={all} places={places} fixed={fixed} />
    </>,
  );
  const tell = async (at: DOMRect | undefined) => {
    act(() => places.publish("doc", all, place(at)));
    await drawn();
  };
  act(() => {
    all.publish("doc", {}, tools);
    all.inFront("doc", true);
  });
  await tell(new DOMRect(160, 100, 400, 40));
  return { tell, focus, text: screen.getByLabelText("text") };
}
const handle = () => screen.queryByRole("button", { name: "Paragraph Tools" });
const strip = () => screen.queryByRole("toolbar");

it("a text shows a handle in the margin, and its tools only after a click on it", async () => {
  const bold = tool("bold", { atSelection: true, pressed: false });
  const link = tool("link", { atSelection: true });
  const { tell, text } = await shown("text", [bold, link, tool("save")]);
  expect(strip()).toBeNull();
  expect(handle()?.style.left).toBe("140px");
  fireEvent.click(handle() as HTMLElement);
  expect(screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual([
    "Paragraph Tools",
    "bold",
    "link",
  ]);
  // under the paragraph, never on it
  expect(strip()?.parentElement?.style.top).toBe("146px");
  // a switch may be wanted with others, what was done once is done
  fireEvent.click(screen.getByRole("button", { name: "bold" }));
  expect(bold.run).toHaveBeenCalledTimes(1);
  expect(strip()).not.toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "link" }));
  expect(link.run).toHaveBeenCalledTimes(1);
  expect(strip()).toBeNull();
  // typing and a click elsewhere close them
  for (const away of [
    () => fireEvent.keyDown(text, { key: "a" }),
    () => fireEvent.pointerDown(text),
  ]) {
    fireEvent.click(handle() as HTMLElement);
    expect(strip()).not.toBeNull();
    away();
    expect(strip()).toBeNull();
  }
  // out of sight, no handle
  await tell(new DOMRect(160, 800, 400, 40));
  expect(handle()).toBeNull();
});

it("Alt+F10 opens a paragraph's tools with the focus in them, Escape gives it back", async () => {
  const { focus, text } = await shown("text", [tool("bold", { atSelection: true })]);
  fireEvent.keyDown(text, { key: "F10", altKey: true });
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "bold" }));
  fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
  expect(strip()).toBeNull();
  expect(focus).toHaveBeenCalledTimes(1);
});

it("by keyboard, the arrows lead from a value to the tools beside it, and choosing keeps them", async () => {
  // an editor takes the focus as it changes its text
  const set = vi.fn(() => screen.getByLabelText("text").focus());
  const choices = ["normal", "title"].map((id) => ({ id, label: id }));
  const style = tool("style", {
    atSelection: true,
    value: { type: "choice", is: "normal", choices, set },
  });
  const { text } = await shown("text", [style, tool("bold", { atSelection: true })]);
  fireEvent.keyDown(text, { key: "F10", altKey: true });
  const field = screen.getByRole("combobox", { name: "style" });
  const bold = screen.getByRole("button", { name: "bold" });
  expect(document.activeElement).toBe(field);
  fireEvent.change(field, { target: { value: "title" } });
  expect(set).toHaveBeenCalledExactlyOnceWith("title");
  await drawn();
  await drawn();
  expect(strip()).not.toBeNull();
  expect(document.activeElement).toBe(field);
  // the arrow is the toolbar's: the field keeps its value
  expect(fireEvent.keyDown(field, { key: "ArrowRight" })).toBe(false);
  await vi.waitFor(() => expect(document.activeElement).toBe(bold));
  fireEvent.keyDown(bold, { key: "ArrowLeft" });
  await vi.waitFor(() => expect(document.activeElement).toBe(field));
});

it("a shape has its tools beside it while it is selected, over it where there is room", async () => {
  const { tell, text } = await shown("shape", [tool("fill", { atSelection: true })]);
  expect(handle()).toBeNull();
  expect(strip()?.getAttribute("aria-label")).toBe("Selection Tools");
  fireEvent.keyDown(text, { key: "F10", altKey: true });
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "fill" }));
  await tell(undefined);
  expect(strip()).toBeNull();
});

it("on a phone nothing stands at a shape: its tools are in the bar", async () => {
  await shown("shape", [tool("fill", { atSelection: true })], true);
  expect(strip()).toBeNull();
});

it("without tools for what is selected there is nothing", async () => {
  await shown("text", [tool("save")]);
  expect(handle()).toBeNull();
});

it("the tools stand clear of what is selected, and within the view", () => {
  const within = new DOMRect(0, 0, 400, 300);
  const size = { width: 200, height: 50 };
  const at = (y: number, height: number, x = 20) => ({
    within,
    at: new DOMRect(x, y, 100, height),
  });
  expect(beside(at(100, 20), size, "under")).toEqual({ left: 20, top: 126 });
  expect(beside(at(100, 20), size, "over")).toEqual({ left: 20, top: 44 });
  expect(beside(at(270, 20), size, "under").top).toBe(214);
  expect(beside(at(10, 20), size, "over").top).toBe(36);
  expect(beside(at(10, 280, 350), size, "under")).toEqual({ left: 198, top: 248 });
});
