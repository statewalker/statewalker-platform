// The Outline view: it follows the editor worked in and its cursor, goes to an entry in that
// editor's view, and keeps what was collapsed.

import type { DocumentOutline } from "@statewalker/core.sdk/client";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { rowsIn, rowsOf } from "../../src/shell/outline-pages.js";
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
/** A document of `count` pages: what the Outline drew is in `drawn`. */
const paged = (count: number, more: Partial<DocumentOutline> = {}) => {
  const drawn = new Set<number>();
  const go = vi.fn();
  const pages = {
    title: "Pages",
    item: "Page",
    sizes: Array.from({ length: count }, () => ({ width: 112, height: 150 })),
    active: 1,
    draw: vi.fn((page: number, _into: HTMLElement) => {
      drawn.add(page);
      return () => void drawn.delete(page);
    }),
    go,
  };
  return { drawn, go, draw: pages.draw, shown: outline({ pages, ...more }) };
};
// jsdom lays nothing out: the list of pages is 260 px wide and 400 high
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(260);
vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(400);
beforeEach(() => localStorage.clear());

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

it("lists the pages by their thumbnails, and draws only those in sight", async () => {
  const outlines = new Outlines();
  const { container } = render(<OutlineView outlines={outlines} />);
  const { drawn, go, draw, shown } = paged(500);
  act(() => {
    outlines.inFront("pdf", true);
    outlines.publish("pdf", {}, shown);
  });
  expect(names()).toEqual(["/a", "/a/b", "/f"]);
  await vi.waitFor(() => expect(drawn.has(1)).toBe(true));
  // two beside one another, four rows
  expect([...drawn].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  expect(screen.getByRole("button", { name: "Page 1" }).getAttribute("aria-current")).toBe("page");
  // a picture drawn by the viewer's own tree would keep the click from its button
  const into = draw.mock.calls[0]?.[1] as HTMLElement | undefined;
  expect(into?.className).toContain("pointer-events-none");
  // far down: what is gone by on the way is not asked for
  const list = container.querySelector("[data-outline-pages]") as HTMLElement;
  for (const top of [5000, 10_000, 20_000])
    act(() => {
      list.scrollTop = top;
      fireEvent.scroll(list);
    });
  await vi.waitFor(() => expect(drawn.has(217)).toBe(true));
  expect(drawn.has(1)).toBe(false);
  expect(draw.mock.calls.length).toBeLessThan(30);
  fireEvent.click(screen.getByRole("button", { name: "Page 217" }));
  expect(go).toHaveBeenCalledWith(217);
});

it("folds its sections, and has none for the pages or the titles alone", () => {
  const outlines = new Outlines();
  const { unmount } = render(<OutlineView outlines={outlines} />);
  act(() => {
    outlines.inFront("pdf", true);
    outlines.publish("pdf", {}, paged(3).shown);
  });
  fireEvent.click(screen.getByRole("button", { name: /^Pages/ }));
  expect(screen.queryByRole("button", { name: "Page 1" })).toBeNull();
  expect(names()).toHaveLength(3);
  unmount();
  // kept
  render(<OutlineView outlines={outlines} />);
  expect(screen.queryByRole("button", { name: "Page 1" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Contents" }));
  expect(names()).toEqual([]);
  act(() => outlines.publish("pdf", {}, paged(3, { entries: [] }).shown));
  expect(screen.queryByRole("button", { name: /^Pages/ })).toBeNull();
  expect(screen.getByRole("button", { name: "Page 3" })).toBeTruthy();
});

it("places rows as high as their highest page", () => {
  const sizes = [100, 150, 80, 60, 40].map((height) => ({ width: 112, height }));
  const starts = rowsOf(sizes, 2);
  expect(starts).toEqual([0, 186, 302, 378]);
  expect(rowsIn(starts, 0, 100)).toEqual([0, 1]);
  expect(rowsIn(starts, 190, 310)).toEqual([1, 3]);
  expect(rowsIn(starts, 1000, 1100)).toEqual([3, 3]);
  expect(rowsIn([0], 0, 100)).toEqual([0, 0]);
});
