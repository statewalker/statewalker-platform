// The Outline view: it follows the editor worked in and its cursor, goes to an entry in that
// editor's view, and keeps what was collapsed.

import type { DocumentOutline } from "@statewalker/core.sdk/client";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { OutlineView } from "../../src/shell/outline-view.js";
import { Outlines } from "../../src/shell/outlines.js";

const outline = (more: Partial<DocumentOutline> = {}): DocumentOutline => ({
  entries: [
    { id: "/a", label: "Plan", children: [{ id: "/a/b", label: "Goals" }] },
    { id: "/f", label: "run", kind: "function" },
  ],
  go: vi.fn(),
  ...more,
});
const names = () => screen.queryAllByRole("treeitem").map((e) => e.getAttribute("data-value"));
const selected = () =>
  screen
    .queryAllByRole("treeitem")
    .filter((e) => e.getAttribute("aria-selected") === "true")
    .map((e) => e.getAttribute("data-value"));

it("follows the view worked in: not a side panel, and one in the centre without an outline", () => {
  const outlines = new Outlines();
  render(<OutlineView outlines={outlines} />);
  expect(screen.getByText(/No outline to show/)).toBeTruthy();
  act(() => {
    outlines.inFront("note", true); // before its editor has read it
    outlines.publish("note", {}, outline({ active: "/a/b" }));
    outlines.publish("other", {}, outline({ entries: [{ id: "/x", label: "Other" }] }));
  });
  expect(names()).toEqual(["/a", "/a/b", "/f"]);
  expect(selected()).toEqual(["/a/b"]);
  act(() => outlines.inFront("files", false));
  expect(names()).toEqual(["/a", "/a/b", "/f"]);
  act(() => outlines.inFront("other", true));
  expect(names()).toEqual(["/x"]);
  act(() => outlines.inFront("image", true));
  expect(names()).toEqual([]);
  act(() => outlines.inFront("note", true));
  act(() => outlines.keep(["other", "image"])); // closed
  expect(names()).toEqual([]);
});

it("shows the document's outline once read, though a side panel came to the front since", () => {
  const outlines = new Outlines();
  render(<OutlineView outlines={outlines} />);
  act(() => {
    outlines.inFront("note", true);
    outlines.inFront("files", false);
    outlines.publish("note", {}, outline());
  });
  expect(names()).toEqual(["/a", "/a/b", "/f"]);
});

it("says that a document has nothing to list yet, and that a long one is cut", () => {
  const outlines = new Outlines();
  render(<OutlineView outlines={outlines} />);
  act(() => {
    outlines.inFront("note", true);
    outlines.publish("note", {}, outline({ entries: [] }));
  });
  expect(screen.getByText(/no headings/)).toBeTruthy();
  act(() => outlines.publish("note", {}, outline({ more: true })));
  expect(screen.getByText("Only the first 3 entries are listed.")).toBeTruthy();
});

it("brings the view to the front and goes to the entry chosen", () => {
  const outlines = new Outlines();
  const reveal = vi.fn();
  outlines.onReveal(reveal);
  const shown = outline();
  render(<OutlineView outlines={outlines} />);
  act(() => {
    outlines.inFront("note", true);
    outlines.publish("note", {}, shown);
  });
  fireEvent.click(screen.getByText("Goals"));
  expect(reveal).toHaveBeenCalledWith("note");
  expect(shown.go).toHaveBeenCalledWith("/a/b");
});

it("goes to the entry once its editor is drawn again (a phone shows one view at a time)", () => {
  const outlines = new Outlines();
  const by = {};
  const first = outline();
  render(<OutlineView outlines={outlines} />);
  act(() => {
    outlines.inFront("note", false);
    outlines.publish("note", by, first);
    outlines.retire(by);
    outlines.inFront("outline-", false);
  });
  fireEvent.click(screen.getByText("run"));
  expect(first.go).not.toHaveBeenCalled();
  const again = outline();
  act(() => outlines.publish("note", {}, again));
  expect(again.go).toHaveBeenCalledWith("/f");
});

it("keeps what is collapsed as the text changes, and marks the entry that hides the cursor", () => {
  const outlines = new Outlines();
  render(<OutlineView outlines={outlines} />);
  act(() => {
    outlines.inFront("note", true);
    outlines.publish("note", {}, outline());
  });
  fireEvent.keyDown(screen.getByRole("treeitem", { name: /Plan/ }), { key: "ArrowLeft" });
  expect(names()).toEqual(["/a", "/f"]);
  act(() => outlines.publish("note", {}, outline({ active: "/a/b" })));
  expect(names()).toEqual(["/a", "/f"]);
  expect(selected()).toEqual(["/a"]);
});

it("a drawing's layers are hidden, locked and moved from their rows", () => {
  const outlines = new Outlines();
  const [go, hide, lock, move] = [vi.fn(), vi.fn(), vi.fn(), vi.fn()];
  const entries = [
    { id: "a", label: "Sky", hidden: true },
    { id: "b", label: "Sea" },
  ];
  render(<OutlineView outlines={outlines} />);
  act(() => {
    outlines.inFront("map", true);
    outlines.publish("map", {}, { entries, go, hide, lock, move, layers: true });
  });
  expect(screen.getByRole("tree", { name: "Layers" })).toBeTruthy();
  const sky = screen.getByRole("button", { name: "Hide Sky" });
  expect(sky.getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(sky);
  expect(hide).toHaveBeenCalledWith("a", false);
  fireEvent.click(screen.getByRole("button", { name: "Lock Sea" }));
  expect(lock).toHaveBeenCalledWith("b", true);
  fireEvent.click(screen.getAllByRole("button", { name: "Move Up" })[1] as Element);
  expect(move).toHaveBeenLastCalledWith("b", "up");
  const row = screen.getAllByRole("treeitem")[0] as Element;
  fireEvent.keyDown(row, { key: "ArrowDown", altKey: true, shiftKey: true });
  expect(move).toHaveBeenLastCalledWith("a", "down");
  expect(go).not.toHaveBeenCalled();
});
