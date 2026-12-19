// @vitest-environment jsdom
// The explorer's tree on the kit's Tree (statewalker-platform#208): the tree takes the focus and
// sends the keys to the runtime, which holds the whole tree and its window of rows; each row is a
// kit TreeItem with its level, expansion, selection and the cursor (aria-current).

import type { ComponentProps } from "@statewalker/webrun-views-react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { FilesTree } from "../client/files-components.js";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  // jsdom has no scrolling element: the page's is the tree's scroll parent here
  if (!document.scrollingElement)
    Object.defineProperty(document, "scrollingElement", { value: document.documentElement });
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never;
});
afterEach(cleanup);

function tree(mode: "tree" | "list" = "tree") {
  const model = {
    mode,
    total: 2,
    offset: 0,
    selectedIndex: 0,
    labels: { tree: "Tree", list: "List", more: "More" },
    rows: [
      {
        index: 0,
        uri: "resource://notes",
        name: "notes",
        kind: "mount",
        depth: 0,
        root: true,
        expanded: true,
        cursor: true,
        icon: "folder",
      },
      {
        index: 1,
        uri: "resource://notes/a.md",
        name: "a.md",
        kind: "file",
        depth: 1,
        selected: true,
        icon: "file",
      },
    ],
  };
  const run = vi.fn(async (_surface: string, _action: unknown) => undefined);
  const client = { model: () => model, run, onChange: () => () => {} };
  const props = { client, surfaceId: "explorer", props: {}, node: {} } as unknown as ComponentProps;
  render(<FilesTree {...props} />);
  return run;
}

it("is the kit's Tree, focused itself, its rows kit TreeItems with their states", () => {
  tree();
  const root = screen.getByRole("tree", { name: "Files" });
  expect(root.getAttribute("data-slot")).toBe("tree");
  expect(root.tabIndex).toBe(0);
  expect(root.getAttribute("aria-multiselectable")).toBe("true");
  expect(root.getAttribute("data-mode")).toBe("tree");
  const [folder, file] = screen.getAllByRole("treeitem") as [HTMLElement, HTMLElement];
  expect(folder.getAttribute("data-slot")).toBe("tree-item");
  expect(folder.getAttribute("data-uri")).toBe("resource://notes");
  expect(folder.getAttribute("data-kind")).toBe("mount");
  expect(folder.getAttribute("aria-level")).toBe("1");
  expect(folder.getAttribute("aria-expanded")).toBe("true");
  expect(folder.getAttribute("aria-current")).toBe("true");
  expect(folder.getAttribute("aria-selected")).toBe("false");
  expect(folder.hasAttribute("tabindex")).toBe(false);
  expect(file.getAttribute("aria-level")).toBe("2");
  expect(file.hasAttribute("aria-expanded")).toBe(false);
  expect(file.getAttribute("aria-selected")).toBe("true");
});

it("sends the keys to the runtime and keeps the focus on the tree", () => {
  const run = tree();
  const root = screen.getByRole("tree");
  act(() => root.focus());
  fireEvent.keyDown(root, { key: "ArrowDown" });
  fireEvent.keyDown(root, { key: "ArrowRight" });
  fireEvent.keyDown(root, { key: "Enter" });
  const sent = run.mock.calls.map(([, a]) => a as unknown as { name: string; context: object });
  expect(sent.filter((a) => a.name !== "scroll")).toEqual([
    { name: "move", context: { by: 1, extend: false } },
    { name: "right", context: {} },
    { name: "click", context: { uri: "resource://notes", kind: "mount" } },
  ]);
  expect(document.activeElement).toBe(root);
});

it("draws a list without levels' expansion", () => {
  tree("list");
  expect(screen.getByRole("tree").getAttribute("data-mode")).toBe("list");
  const [folder] = screen.getAllByRole("treeitem") as [HTMLElement];
  expect(folder.hasAttribute("aria-expanded")).toBe(false);
  expect(folder.getAttribute("aria-level")).toBe("1");
});

// Right-to-left (statewalker/statewalker-root#914): Left and Right swap, so the key towards the
// text's end (Left under dir="rtl") goes into a folder, and the other one out of it.
it("swaps Left and Right under dir=rtl", () => {
  document.documentElement.dir = "rtl";
  try {
    const run = tree();
    const root = screen.getByRole("tree");
    act(() => root.focus());
    fireEvent.keyDown(root, { key: "ArrowLeft" });
    fireEvent.keyDown(root, { key: "ArrowRight" });
    const sent = run.mock.calls.map(([, a]) => (a as unknown as { name: string }).name);
    expect(sent.filter((n) => n !== "scroll")).toEqual(["right", "left"]);
  } finally {
    document.documentElement.dir = "";
  }
});

// The chevron is mirrored under rtl (Icon's directional set, statewalker/statewalker-root#914),
// so an open folder's turns the other way to point down (gate pass 1, H1 of statewalker-platform#472).
it("turns an open folder's mirrored chevron down under rtl too", () => {
  tree();
  const [folder] = screen.getAllByRole("treeitem") as [HTMLElement];
  const chevron = folder.querySelector('[data-icon="chevron-right"]') as Element;
  expect(chevron.getAttribute("class")).toContain("rtl:-scale-x-100");
  expect(chevron.getAttribute("class")).toContain("rtl:-rotate-90");
});
