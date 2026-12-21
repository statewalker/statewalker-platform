// Tree: the WAI-ARIA tree pattern on the kit's Collapsible (statewalker-platform#208): roles and
// ARIA states, roving focus and the pattern's keys, selection, controlled and uncontrolled
// expansion, children rendered only when expanded, and a data-slot on every part.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it } from "vitest";
import { Tree, TreeGroup, TreeItem, TreeItemContent } from "../src/index.js";

afterEach(cleanup);

type Node = { name: string; children?: Node[] };

const FILES: Node[] = [
  {
    name: "src",
    children: [
      { name: "index.ts" },
      { name: "lib", children: [{ name: "a.ts" }, { name: "b.ts" }] },
    ],
  },
  { name: "README.md" },
];

let rendered = 0;

function File({ node, path }: { node: Node; path: string }) {
  rendered++;
  const value = `${path}${node.name}`;
  return (
    <TreeItem value={value}>
      <TreeItemContent>{node.name}</TreeItemContent>
      {node.children ? (
        <TreeGroup>
          {() => node.children?.map((c) => <File key={c.name} node={c} path={`${value}/`} />)}
        </TreeGroup>
      ) : null}
    </TreeItem>
  );
}

function Files(props: Partial<React.ComponentProps<typeof Tree>>) {
  return (
    <Tree aria-label="Files" {...props}>
      {FILES.map((n) => (
        <File key={n.name} node={n} path="" />
      ))}
    </Tree>
  );
}

const item = (name: string) => screen.getByRole("treeitem", { name: new RegExp(`^${name}`) });
const names = () =>
  screen
    .getAllByRole("treeitem")
    .map((e) => e.querySelector("[data-slot=tree-item-content]")?.textContent);
const press = (key: string, init: object = {}) =>
  fireEvent.keyDown(document.activeElement as Element, { key, ...init });

it("is a tree of treeitems, a parent's children in a group, each part with its data-slot", () => {
  const { container } = render(<Files defaultExpanded={["src"]} />);
  const tree = screen.getByRole("tree", { name: "Files" });
  expect(tree.getAttribute("data-slot")).toBe("tree");
  expect(names()).toEqual(["src", "index.ts", "lib", "README.md"]);
  const src = item("src");
  expect(src.getAttribute("data-slot")).toBe("tree-item");
  expect(src.getAttribute("aria-level")).toBe("1");
  expect(src.getAttribute("aria-expanded")).toBe("true");
  expect(item("lib").getAttribute("aria-level")).toBe("2");
  expect(item("lib").getAttribute("aria-expanded")).toBe("false");
  expect(item("README.md").hasAttribute("aria-expanded")).toBe(false);
  const group = screen.getByRole("group");
  expect(group.getAttribute("data-slot")).toBe("tree-group");
  expect(group.parentElement).toBe(src);
  expect(container.querySelectorAll("[data-slot=tree-item-content]")).toHaveLength(4);
  expect(container.querySelector("[data-slot=tree-item-indicator]")).toBeTruthy();
  // single selection by default: aria-selected on every item
  expect(src.getAttribute("aria-selected")).toBe("false");
  expect(tree.hasAttribute("aria-multiselectable")).toBe(false);
});

it("renders a parent's children only when it is expanded", () => {
  rendered = 0;
  render(<Files />);
  expect(names()).toEqual(["src", "README.md"]);
  expect(rendered).toBe(2);
  fireEvent.click(item("src").querySelector("[data-slot=tree-item-indicator]") as HTMLElement);
  expect(names()).toEqual(["src", "index.ts", "lib", "README.md"]);
  expect(rendered).toBe(4);
});

it("has one tab stop, the first item or the selected one", () => {
  render(<Files defaultExpanded={["src"]} defaultSelected={["src/lib"]} />);
  const stops = screen.getAllByRole("treeitem").filter((e) => e.tabIndex === 0);
  expect(stops).toEqual([item("lib")]);
  cleanup();
  render(<Files />);
  expect(screen.getAllByRole("treeitem").filter((e) => e.tabIndex === 0)).toEqual([item("src")]);
});

it("moves with Up, Down, Home and End over the visible items", () => {
  render(<Files defaultExpanded={["src"]} />);
  act(() => item("src").focus());
  press("ArrowDown");
  expect(document.activeElement).toBe(item("index.ts"));
  press("ArrowDown");
  press("ArrowDown");
  expect(document.activeElement).toBe(item("README.md"));
  press("ArrowDown"); // the last stays
  expect(document.activeElement).toBe(item("README.md"));
  press("ArrowUp");
  expect(document.activeElement).toBe(item("lib"));
  press("Home");
  expect(document.activeElement).toBe(item("src"));
  press("End");
  expect(document.activeElement).toBe(item("README.md"));
  // the focused item is the tab stop
  expect(screen.getAllByRole("treeitem").filter((e) => e.tabIndex === 0)).toEqual([
    item("README.md"),
  ]);
});

it("expands with Right then goes to the first child; Left collapses, then goes to the parent", () => {
  render(<Files />);
  act(() => item("src").focus());
  press("ArrowRight");
  expect(item("src").getAttribute("aria-expanded")).toBe("true");
  expect(document.activeElement).toBe(item("src"));
  press("ArrowRight");
  expect(document.activeElement).toBe(item("index.ts"));
  press("ArrowRight"); // a leaf: nothing
  expect(document.activeElement).toBe(item("index.ts"));
  press("ArrowLeft"); // a leaf: to its parent
  expect(document.activeElement).toBe(item("src"));
  press("ArrowLeft");
  expect(item("src").getAttribute("aria-expanded")).toBe("false");
  expect(names()).toEqual(["src", "README.md"]);
  press("ArrowLeft"); // a closed top-level item: nothing
  expect(document.activeElement).toBe(item("src"));
});

it("expands every sibling with *, and goes to an item by its first letter", () => {
  render(<Files defaultExpanded={["src"]} />);
  act(() => item("index.ts").focus());
  press("*");
  expect(item("lib").getAttribute("aria-expanded")).toBe("true");
  press("b");
  expect(document.activeElement).toBe(item("b.ts"));
  press("r");
  expect(document.activeElement).toBe(item("README.md"));
});

it("activates with Enter and a click; selects with Space and a click", () => {
  const activated: string[] = [];
  const selections: string[][] = [];
  render(
    <Files
      defaultExpanded={["src"]}
      onActivate={(v) => activated.push(v)}
      onSelectedChange={(v) => selections.push(v)}
    />,
  );
  act(() => item("lib").focus());
  press("Enter");
  expect(activated).toEqual(["src/lib"]);
  expect(item("lib").getAttribute("aria-selected")).toBe("true");
  press("ArrowDown");
  press(" ");
  expect(item("README.md").getAttribute("aria-selected")).toBe("true");
  expect(item("lib").getAttribute("aria-selected")).toBe("false");
  fireEvent.click(item("index.ts").querySelector("[data-slot=tree-item-content]") as Element);
  expect(activated).toEqual(["src/lib", "src/index.ts"]);
  expect(document.activeElement).toBe(item("index.ts"));
  expect(selections).toEqual([["src/lib"], ["README.md"], ["src/index.ts"]]);
});

it("selects several in multiple mode: Space and Ctrl-click toggle", () => {
  render(<Files selectionMode="multiple" defaultExpanded={["src"]} />);
  expect(screen.getByRole("tree").getAttribute("aria-multiselectable")).toBe("true");
  act(() => item("src").focus());
  press(" ");
  press("ArrowDown");
  press(" ");
  const selected = () =>
    screen
      .getAllByRole("treeitem")
      .filter((e) => e.getAttribute("aria-selected") === "true")
      .map((e) => e.getAttribute("data-value"));
  expect(selected()).toEqual(["src", "src/index.ts"]);
  fireEvent.click(item("src").querySelector("[data-slot=tree-item-content]") as Element, {
    ctrlKey: true,
  });
  expect(selected()).toEqual(["src/index.ts"]);
  fireEvent.click(item("lib").querySelector("[data-slot=tree-item-content]") as Element);
  expect(selected()).toEqual(["src/lib"]);
});

it("has no aria-selected without selection", () => {
  render(<Files selectionMode="none" />);
  expect(item("src").hasAttribute("aria-selected")).toBe(false);
});

it("follows its expanded prop when controlled, asking for changes", () => {
  const asked: string[][] = [];
  function Controlled() {
    const [expanded, setExpanded] = useState<string[]>([]);
    return (
      <>
        <button type="button" onClick={() => setExpanded(["src", "src/lib"])}>
          open
        </button>
        <Files
          expanded={expanded}
          onExpandedChange={(next) => {
            asked.push(next);
            if (next.length < 2) setExpanded(next);
          }}
        />
      </>
    );
  }
  render(<Controlled />);
  act(() => item("src").focus());
  press("ArrowRight");
  expect(asked).toEqual([["src"]]);
  expect(item("src").getAttribute("aria-expanded")).toBe("true");
  press("ArrowDown");
  press("ArrowDown");
  press("ArrowRight"); // refused by the owner
  expect(asked).toEqual([["src"], ["src", "src/lib"]]);
  expect(item("lib").getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(screen.getByRole("button", { name: "open" }));
  expect(item("lib").getAttribute("aria-expanded")).toBe("true");
  expect(names()).toEqual(["src", "index.ts", "lib", "a.ts", "b.ts", "README.md"]);
});

it("keeps the focus in the tree when a parent of the focused item collapses", () => {
  render(<Files defaultExpanded={["src", "src/lib"]} />);
  act(() => item("a.ts").focus());
  fireEvent.click(item("src").querySelector("[data-slot=tree-item-indicator]") as Element);
  expect(document.activeElement).toBe(item("src"));
});

it("copes with thousands of items, drawing only the expanded ones", () => {
  const big: Node[] = Array.from({ length: 50 }, (_, i) => ({
    name: `dir${i}`,
    children: Array.from({ length: 100 }, (_, j) => ({ name: `file${i}-${j}` })),
  }));
  rendered = 0;
  render(
    <Tree aria-label="Big" defaultExpanded={["dir0"]}>
      {big.map((n) => (
        <File key={n.name} node={n} path="" />
      ))}
    </Tree>,
  );
  expect(screen.getAllByRole("treeitem")).toHaveLength(150);
  expect(rendered).toBe(150);
});

it("leaves the keys and the focus to its owner when the tree itself takes the focus", () => {
  render(
    <Tree aria-label="Flat" focus="tree" selectionMode="multiple">
      <TreeItem value="a" level={1} expandable expanded aria-current>
        a
      </TreeItem>
      <TreeItem value="b" level={2} selected>
        b
      </TreeItem>
    </Tree>,
  );
  const tree = screen.getByRole("tree");
  expect(tree.tabIndex).toBe(0);
  const [a, b] = screen.getAllByRole("treeitem") as [HTMLElement, HTMLElement];
  expect(a.hasAttribute("tabindex")).toBe(false);
  expect(a.getAttribute("aria-expanded")).toBe("true");
  expect(a.getAttribute("aria-level")).toBe("1");
  expect(b.getAttribute("aria-level")).toBe("2");
  expect(b.getAttribute("aria-selected")).toBe("true");
  expect(a.getAttribute("aria-selected")).toBe("false");
  act(() => tree.focus());
  fireEvent.keyDown(tree, { key: "ArrowDown" });
  expect(document.activeElement).toBe(tree);
});

it("moves over a disabled item but never selects, activates or expands it", () => {
  const calls: string[] = [];
  render(
    <Tree
      aria-label="Disabled"
      onActivate={(v) => calls.push(`activate ${v}`)}
      onSelectedChange={(v) => calls.push(`select ${v}`)}
      onExpandedChange={(v) => calls.push(`expand ${v}`)}
    >
      <TreeItem value="a" disabled>
        <TreeItemContent>a</TreeItemContent>
        <TreeGroup>
          <TreeItem value="a/x">
            <TreeItemContent>x</TreeItemContent>
          </TreeItem>
        </TreeGroup>
      </TreeItem>
      <TreeItem value="b">
        <TreeItemContent>b</TreeItemContent>
        <TreeGroup>
          <TreeItem value="b/y">
            <TreeItemContent>y</TreeItemContent>
          </TreeItem>
        </TreeGroup>
      </TreeItem>
    </Tree>,
  );
  act(() => item("a").focus());
  for (const key of ["Enter", " ", "ArrowRight"]) press(key);
  expect(calls).toEqual([]);
  expect(item("a").getAttribute("aria-expanded")).toBe("false");
  expect(item("a").getAttribute("aria-selected")).toBe("false");
  press("*"); // the enabled sibling only
  expect(calls).toEqual(["expand b"]);
  press("ArrowDown"); // the focus still moves
  expect(document.activeElement).toBe(item("b"));
});

// Right-to-left (statewalker/statewalker-root#914, ADR rtl-and-white-labelling decision 4): the
// tree's Right and Left swap, so the key pointing at a child (the text's end) expands it.
it("swaps Right and Left under dir=rtl: Left expands and goes in, Right collapses and goes out", () => {
  render(
    <div dir="rtl">
      <Files />
    </div>,
  );
  act(() => item("src").focus());
  press("ArrowLeft");
  expect(item("src").getAttribute("aria-expanded")).toBe("true");
  press("ArrowLeft");
  expect(document.activeElement).toBe(item("index.ts"));
  press("ArrowRight"); // a leaf: to its parent
  expect(document.activeElement).toBe(item("src"));
  press("ArrowRight");
  expect(item("src").getAttribute("aria-expanded")).toBe("false");
});
