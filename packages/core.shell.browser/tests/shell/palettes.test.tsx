// The tools beside and over a document: those of the hand in a strip, and the groups a person pulls
// out of the toolbox as palettes, kept per kind of document.

import type { EditorTool } from "@statewalker/core.sdk/client";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { groupOf, HAND, kindOf, Palettes, pagePalettes } from "../../src/shell/palettes.js";
import { DocumentArea, HandStrip } from "../../src/shell/palettes-view.js";
import { Toolbox } from "../../src/shell/toolbox.js";
import { pageTools } from "../../src/shell/tools.js";

const PANEL = "editor:resource://notes/a.svg#org.example/drawing";
const OTHER = "editor:resource://notes/b.svg#org.example/drawing";
const TEXT = "editor:resource://notes/a.md#org.example/text";

const by = {};
beforeEach(() => pagePalettes.reset());
afterEach(() => {
  cleanup();
  act(() => pageTools.retire(by));
});

const tool = (id: string, more: Partial<EditorTool> = {}): EditorTool => ({
  id,
  label: id,
  run: vi.fn(),
  ...more,
});
const TOOLS = [
  tool("save"),
  tool("bold", { group: "marks", pressed: false }),
  tool("italic", { group: "marks", pressed: false }),
  tool("select", { inHand: true, pressed: true, key: "V" }),
  tool("rectangle", { inHand: true, pressed: false, key: "R" }),
];

function show(panel = PANEL, tools = TOOLS) {
  act(() => pageTools.publish(panel, by, tools));
  const shown = render(
    <div>
      <Toolbox panelId={panel} />
      <DocumentArea panelId={panel}>
        <p>the document</p>
      </DocumentArea>
    </div>,
  );
  return shown;
}
const names = (of: HTMLElement) =>
  within(of)
    .getAllByRole("button")
    .map((b) => b.getAttribute("aria-label"));
const bar = () => screen.getByRole("toolbar", { name: "Tools" });
const strip = () => screen.queryByRole("toolbar", { name: "Tools in Hand" });
const palette = (name = /^Floating Tools/) => screen.queryByRole("region", { name });
const choose = (on: string, item: string) => {
  fireEvent.contextMenu(screen.getByRole("button", { name: on }));
  fireEvent.click(screen.getByRole("menuitem", { name: item }));
};

it("the tools of the hand stand in a strip, not in the toolbox; an editor without any has none", () => {
  show();
  expect(names(bar())).toEqual(["save", "bold", "italic"]);
  expect(names(strip() as HTMLElement)).toEqual(["select", "rectangle"]);
  expect(strip()?.getAttribute("aria-orientation")).toBe("vertical");
  const rectangle = screen.getByRole("button", { name: "rectangle" });
  expect(rectangle.title).toBe("rectangle (R)");
  expect(screen.getByRole("button", { name: "select" }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(rectangle);
  expect(TOOLS[4]?.run).toHaveBeenCalledOnce();
  act(() => pageTools.publish(PANEL, by, [tool("save")]));
  expect(strip()).toBeNull();
});

it("a group is pulled out by its menu, moved with the arrow keys, and put back", () => {
  show();
  choose("italic", "Float These Tools");
  expect(names(bar())).toEqual(["save"]);
  const floating = palette() as HTMLElement;
  expect(floating.getAttribute("aria-label")).toBe("Floating Tools: bold, italic");
  expect([floating.style.insetInlineStart, floating.style.top]).toEqual(["24px", "24px"]);
  const grip = screen.getByRole("button", { name: /^Move These Tools/ });
  fireEvent.keyDown(grip, { key: "ArrowRight" });
  fireEvent.keyDown(grip, { key: "ArrowDown", shiftKey: true });
  expect(pagePalettes.of(kindOf(PANEL))).toEqual({ marks: { x: 34, y: 74 } });
  fireEvent.click(screen.getByRole("button", { name: "bold" }));
  expect(TOOLS[1]?.run).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Put These Tools Back" }));
  expect(palette()).toBeNull();
  expect(names(bar())).toEqual(["save", "bold", "italic"]);
});

it("the strip floats too, and all go back at once", () => {
  show();
  choose("select", "Float These Tools");
  expect(strip()).toBeNull();
  expect(names(palette(/select/) as HTMLElement)).toContain("rectangle");
  choose("bold", "Float These Tools");
  choose("save", "Put All Tools Back");
  expect(palette()).toBeNull();
  expect(strip()).not.toBeNull();
});

it("a group is pulled out of the bar by the pointer, and dropped on it again", () => {
  show();
  const area = document.querySelector("[data-palettes]") as HTMLElement;
  area.getBoundingClientRect = () => new DOMRect(100, 40, 600, 400);
  (document.querySelector("[data-toolbox]") as HTMLElement).getBoundingClientRect = () =>
    new DOMRect(100, 0, 600, 40);
  const point = (x: number, y: number) => ({ clientX: x, clientY: y, button: 0, pointerId: 1 });
  fireEvent.pointerDown(screen.getByRole("button", { name: "bold" }), point(120, 20));
  fireEvent.pointerMove(window, point(125, 30));
  expect(palette()).toBeNull();
  fireEvent.pointerMove(window, point(208, 148));
  fireEvent.pointerUp(window, point(208, 148));
  expect(pagePalettes.of(kindOf(PANEL))).toEqual({ marks: { x: 100, y: 100 } });
  const grip = screen.getByRole("button", { name: /^Move These Tools/ });
  fireEvent.pointerDown(grip, point(210, 150));
  fireEvent.pointerMove(grip, point(230, 160));
  expect(pagePalettes.of(kindOf(PANEL))).toEqual({ marks: { x: 120, y: 110 } });
  fireEvent.pointerMove(grip, point(230, 20));
  fireEvent.pointerUp(grip, point(230, 20));
  expect(palette()).toBeNull();
});

it("a place is that of the kind of document, in this browser, until a reset", () => {
  show();
  choose("bold", "Float These Tools");
  cleanup();
  show(OTHER);
  expect(palette()).not.toBeNull();
  cleanup();
  show(TEXT);
  expect(palette()).toBeNull();
  const again = () => new Palettes(() => "one/two");
  again().float("drawing", "marks", { x: 5.4, y: -3 });
  expect(again().of("drawing")).toEqual({ marks: { x: 5, y: 0 } });
  again().reset();
  expect(again().of("drawing")).toEqual({});
  localStorage.setItem("statewalker.tool-palettes:one/two", '{"drawing":{"marks":{"x":"far"}}}');
  expect(again().of("drawing")).toEqual({});
});

it("places are kept for the runtime the page opens, though it is known only after the page loads", () => {
  let runtime = "";
  const palettes = new Palettes(() => runtime);
  runtime = "anna/home";
  palettes.float("drawing", "marks", { x: 4, y: 5 });
  expect(localStorage.getItem("statewalker.tool-palettes:anna/home")).toContain("marks");
});

it("on a phone the strip is a bar, and nothing floats", () => {
  act(() => pageTools.publish(PANEL, by, TOOLS));
  pagePalettes.float(kindOf(PANEL), "marks", { x: 0, y: 0 });
  pagePalettes.float(kindOf(PANEL), HAND, { x: 0, y: 0 });
  render(
    <>
      <HandStrip foot panelId={PANEL} />
      <Toolbox fixed panelId={PANEL} />
    </>,
  );
  expect(strip()?.getAttribute("aria-orientation")).toBe("horizontal");
  expect(names(bar())).toEqual(["save", "bold", "italic"]);
  expect(groupOf(tool("alone"))).toBe("alone");
});
