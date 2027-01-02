// @vitest-environment jsdom
// The explorer's tree on the kit's Tree (statewalker-platform#208): the tree takes the focus and
// sends the keys to the runtime, which holds the whole tree and its window of rows; each row is a
// kit TreeItem with its level, expansion, selection and the cursor (aria-current).

import type { ComponentProps } from "@statewalker/webrun-views-react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { dragged, FilesTree, MountsTable } from "../client/files-components.js";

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

const TOOLS = {
  title: "Explorer",
  options: "More options",
  sort: "Sort",
  nameAsc: "A to Z",
  nameDesc: "Z to A",
  modifiedDesc: "New to old",
  modifiedAsc: "Old to new",
  follow: "Follow the open file",
};

function tree(mode: "tree" | "list" = "tree", more: object = {}) {
  const model = {
    mode,
    total: 2,
    offset: 0,
    selectedIndex: 0,
    selected: "resource://notes",
    selection: ["resource://notes/a.md"],
    labels: { tree: "Tree", list: "List", more: "More", ...TOOLS },
    rows: [
      {
        index: 0,
        uri: "resource://notes",
        name: "notes",
        kind: "mount",
        depth: 0,
        root: true,
        expanded: true,
        icon: "folder",
      },
      {
        index: 1,
        uri: "resource://notes/a.md",
        name: "a.md",
        kind: "file",
        depth: 1,
        icon: "file",
      },
    ],
    ...more,
  };
  const run = vi.fn(async (_surface: string, _action: unknown) => undefined);
  const client = {
    model: () => model,
    surfaceIds: () => ["explorer"],
    run,
    onChange: () => () => {},
  };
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

// The tools (statewalker/statewalker-root#1086): icons in a row, the rest in the "…" menu.
it("draws its tools as one row of icons and the others in the … menu", async () => {
  const run = tree("tree", {
    follow: true,
    sort: { by: "name", desc: false },
    toolbar: [
      { command: "f/new", title: "New File…", icon: "file-plus" },
      { command: "f/folder", title: "New Folder…", icon: "folder-plus" },
      { command: "s3/add", title: "Add S3", icon: "cloud", group: "project" },
      { command: "x/plain", title: "No icon" },
      { command: "f/refresh", title: "Refresh", icon: "refresh-cw", group: "refresh" },
      { command: "e/collapse", title: "Collapse All", icon: "chevrons-down-up" },
    ],
    toolbarGroups: [{ id: "refresh" }, { id: "project" }],
  });
  const row = screen.getByRole("toolbar", { name: "Explorer" });
  const buttons = within(row).getAllByRole("button");
  expect(buttons.map((b) => b.getAttribute("aria-label"))).toEqual([
    "New File…",
    "New Folder…",
    "Collapse All",
    "More options",
  ]);
  expect(buttons.every((b) => b.textContent === "")).toBe(true);
  expect(screen.queryByRole("navigation")).toBeNull(); // the breadcrumb is the list's
  const sent = () =>
    run.mock.calls
      .map(([, a]) => a as unknown as { name: string; context: object })
      .filter((a) => a.name !== "scroll");
  const more = buttons[3] as HTMLElement;
  fireEvent.click(more);
  const entries = await screen.findAllByRole("menuitem");
  expect(entries.map((e) => e.textContent)).toEqual([
    "Tree✓",
    "List",
    "Sort",
    "Follow the open file✓",
    "No icon",
    "Refresh",
    "Add S3",
  ]);
  fireEvent.click(entries[6] as HTMLElement);
  fireEvent.click(more);
  fireEvent.click(await screen.findByRole("menuitem", { name: /^Follow the open file/ }));
  fireEvent.click(more);
  fireEvent.click(await screen.findByRole("menuitem", { name: "Sort" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "New to old" }));
  expect(sent()).toMatchObject([
    { name: "run", context: { command: "s3/add" } },
    { name: "follow", context: { on: false } },
    { name: "sort", context: { by: "modified", desc: true } },
  ]);
});

// The keyboard reaches a file's menu, and a row's buttons (statewalker-platform#926, #927).
it("opens the cursor's menu with the menu key, leaves a button its keys, and selects a range with Shift", async () => {
  const run = tree("tree", { menu: [{ command: "x/versions", title: "Versions…" }] });
  const sent = () =>
    run.mock.calls
      .map(([, a]) => a as unknown as { name: string; context: object })
      .filter((a) => a.name !== "scroll");
  const list = screen.getByRole("tree");
  list.focus();
  fireEvent.contextMenu(list);
  const item = await screen.findByRole("menuitem", { name: "Versions…" });
  fireEvent.keyDown(item, { key: "Escape" });
  await waitFor(() => expect(document.activeElement).toBe(list));
  const [, file] = screen.getAllByRole("treeitem") as [HTMLElement, HTMLElement];
  const more = within(file).getByRole("button", { name: "More" });
  for (const key of ["Enter", " ", "ArrowDown"]) fireEvent.keyDown(more, { key });
  expect(sent()).toEqual([]);
  fireEvent.click(file, { shiftKey: true });
  expect(sent()).toMatchObject([
    { name: "move", context: { to: "resource://notes/a.md", extend: true } },
  ]);
});

// Storages in the tree (statewalker/statewalker-root#1135): each folder's Mount button lists the kinds
// of storage, and mounts there; a mount is reconnected and configured from its row.
it("mounts a storage in the folder whose button is pressed, or at the top", async () => {
  const run = tree("tree", {
    root: "",
    labels: { ...TOOLS, more: "More", mount: "Mount storage here", reconnect: "Reconnect" },
    menu: [
      { command: "x/open", title: "Open" },
      ...["memory", "s3"].map((type) => ({
        ...{ command: "system.files/mount-storage", title: type, group: "storage" },
        args: { type },
      })),
    ],
  });
  const [folder, file] = screen.getAllByRole("treeitem") as [HTMLElement, HTMLElement];
  expect(within(folder).getByRole("button", { name: "Reconnect" })).toBeTruthy();
  expect(within(file).queryByRole("button", { name: "Mount storage here" })).toBeNull();
  fireEvent.click(within(folder).getByRole("button", { name: "Mount storage here" }));
  expect((await screen.findAllByRole("menuitem")).map((e) => e.textContent)).toEqual([
    "memory",
    "s3",
  ]);
  fireEvent.click(screen.getByRole("menuitem", { name: "s3" }));
  fireEvent.click(
    within(screen.getByRole("toolbar")).getByRole("button", { name: "Mount storage here" }),
  );
  fireEvent.click(await screen.findByRole("menuitem", { name: "memory" }));
  const sent = run.mock.calls.map(([, a]) => a as unknown as { name: string; context: object });
  const command = "system.files/mount-storage";
  // the row itself is not clicked
  expect(sent.filter((a) => a.name !== "scroll")).toMatchObject([
    { name: "run", context: { command, uri: "resource://notes", args: { type: "s3" } } },
    { name: "run", context: { command, args: { type: "memory" } } },
  ]);
  expect(sent.at(-1)?.context).not.toHaveProperty("uri");
});

it("says why a storage does not answer, with what mends it", () => {
  const run = tree("tree", {
    labels: { ...TOOLS, reconnect: "Reconnect", configure: "Configure…" },
    rows: [
      {
        ...{ index: 0, uri: "resource://s3#error", kind: "error", name: "Access denied", depth: 1 },
        ...{ mount: "resource://s3", icon: "alert" },
      },
    ],
  });
  const alert = screen.getByRole("alert");
  expect(alert.textContent).toContain("Access denied");
  expect(within(alert).getByRole("button", { name: "Reconnect" })).toBeTruthy();
  fireEvent.click(within(alert).getByRole("button", { name: "Configure…" }));
  expect(run.mock.calls.at(-1)?.[1]).toMatchObject({
    name: "run",
    context: { command: "system.files/configure-mount", uri: "resource://s3" },
  });
});

it("says in the settings which storage does not answer, and why", () => {
  const model = {
    labels: { silent: "Not connected", reconnect: "Reconnect" },
    mounts: [
      { name: "notes", title: "Notes", mountPoint: "/notes", storage: "database" },
      { name: "s3", title: "Archive", mountPoint: "/s3", storage: "s3: a", error: "No answer" },
    ],
  };
  const run = vi.fn();
  const client = {
    ...{ onChange: () => () => {}, surface: () => ({ dataModel: model }), surfaceIds: () => [] },
    ...{ model: () => model, run },
  } as unknown as ComponentProps["client"];
  const props = { client, surfaceId: "mounts" } as unknown as ComponentProps;
  const { container } = render(<MountsTable {...props} />);
  expect(run.mock.calls.map(([, a]) => a)).toMatchObject([{ name: "check" }]);
  expect(screen.getByRole("alert").textContent).toBe("Not connected: No answer");
  expect(container.querySelector('[data-mount="s3"]')?.contains(screen.getByRole("alert"))).toBe(
    true,
  );
});

// Dragging (statewalker-platform#580): a selection goes whole, storages stay where they are.
it("drags the selection a row is in, without the storages, else the row alone", () => {
  const rows = [
    { uri: "resource://notes", kind: "mount" },
    { uri: "resource://notes/a.md", kind: "file" },
  ];
  const selection = ["resource://notes", "resource://notes/a.md", "resource://notes/far.md"];
  const both = ["resource://notes/a.md", "resource://notes/far.md"];
  expect(dragged("resource://notes/a.md", selection, rows)).toEqual(both);
  expect(dragged("resource://notes/b.md", selection, rows)).toEqual(["resource://notes/b.md"]);

  const all = ["resource://notes/a.md", "resource://notes/b.md"];
  tree("tree", { selection: all });
  const file = screen.getAllByRole("treeitem")[1] as HTMLElement;
  const data = new Map<string, string>();
  const dataTransfer = { setData: (k: string, v: string) => data.set(k, v) };
  fireEvent.dragStart(file, { dataTransfer });
  const uri = file.getAttribute("data-uri") as string;
  expect(data.get("application/x-statewalker-files")).toBe(
    all.includes(uri) ? all.join("\n") : uri,
  );
});

it("takes files of the computer on a folder, beside a file, and beside the rows", () => {
  const run = tree();
  const files = { types: ["Files"], items: [], getData: () => "", dropEffect: "" };
  const [folder, file] = screen.getAllByRole("treeitem") as [HTMLElement, HTMLElement];
  for (const at of [folder, file, screen.getByRole("tree")]) {
    // `false`: the browser is told the drop is taken
    expect(fireEvent.dragOver(at, { dataTransfer: files })).toBe(false);
    expect(fireEvent.drop(at, { dataTransfer: files })).toBe(false);
  }
  // the page's own entries go on folders only
  const own = { types: ["application/x-statewalker-files"], getData: () => "resource://notes/x" };
  expect(fireEvent.dragOver(file, { dataTransfer: own })).toBe(true);
  fireEvent.drop(folder, { dataTransfer: own });
  const drops = run.mock.calls
    .map(([, a]) => a as { name: string; context: object })
    .filter((a) => a.name === "drop");
  expect(drops).toMatchObject([
    { context: { from: ["resource://notes/x"], to: "resource://notes" } },
  ]);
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
    // the row the cursor was moved to, which the runtime has not confirmed yet
    {
      name: "run",
      context: expect.objectContaining({
        command: "system.files/open",
        uri: "resource://notes/a.md",
        args: { reveal: false },
      }),
    },
  ]);
  expect(document.activeElement).toBe(root);
});

it("marks the row clicked at once, then follows the runtime", async () => {
  let taken = () => {};
  const run = tree();
  run.mockImplementation(
    () =>
      new Promise((done) => {
        taken = () => done(undefined);
      }),
  );
  const [folder, file] = screen.getAllByRole("treeitem") as [HTMLElement, HTMLElement];
  fireEvent.click(folder);
  expect(folder.getAttribute("aria-selected")).toBe("true");
  expect(file.getAttribute("aria-selected")).toBe("false");
  // the runtime did not take it: its own selection shows again
  await act(async () => taken());
  expect(folder.getAttribute("aria-selected")).toBe("false");
  expect(file.getAttribute("aria-selected")).toBe("true");
});

it("Enter opens a file as a command of this page: the file takes the keys", () => {
  const row = { index: 0, uri: "resource://notes/a.md", name: "a.md", kind: "file", depth: 0 };
  const run = tree("tree", { rows: [{ ...row, icon: "file" }], selected: row.uri, total: 1 });
  fireEvent.keyDown(screen.getByRole("tree"), { key: "Enter" });
  const { name, context } = (run.mock.calls.at(-1) as unknown[])[1] as {
    name: string;
    context: object;
  };
  expect(name).toBe("run");
  expect(context).toMatchObject({
    command: "system.files/open",
    uri: row.uri,
    args: { reveal: false },
  });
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

it("draws its connection's own window, and scrolls it there, not on the shared explorer (#909)", () => {
  const row = (index: number) => ({
    index,
    uri: `resource://notes/f${index}.txt`,
    name: `f${index}.txt`,
    kind: "file",
    depth: 1,
    icon: "file",
  });
  const models: Record<string, object> = {
    // the shared explorer: its first rows, the same for every tab
    explorer: {
      mode: "tree",
      total: 5000,
      offset: 0,
      selectedIndex: -1,
      labels: {},
      rows: [row(0)],
    },
    // this tab's window, a few rows down
    "explorer@alice/page-1": {
      window: { start: 3, count: 2 },
      offset: 3,
      rows: [row(3), row(4)],
    },
  };
  const run = vi.fn(async (_surface: string, _action: unknown) => undefined);
  const client = {
    model: (id: string) => models[id] ?? {},
    surfaceIds: () => Object.keys(models),
    run,
    onChange: () => () => {},
  };
  const props = { client, surfaceId: "explorer", props: {}, node: {} } as unknown as ComponentProps;
  render(<FilesTree {...props} />);
  expect(screen.getAllByRole("treeitem").map((r) => r.getAttribute("data-uri"))).toEqual([
    "resource://notes/f3.txt",
    "resource://notes/f4.txt",
  ]);
  // the page shows the top of the tree, above its window: it asks its own view for another
  const scrolls = run.mock.calls.filter(([, a]) => (a as { name: string }).name === "scroll");
  expect(scrolls.length).toBeGreaterThan(0);
  expect(new Set(scrolls.map(([surface]) => surface))).toEqual(new Set(["explorer@alice/page-1"]));
});

it("asks the shared explorer again when its own window goes (a reconnect; gate of #473)", () => {
  const row = (index: number) => ({
    index,
    uri: `resource://notes/f${index}.txt`,
    name: `f${index}.txt`,
    kind: "file",
    depth: 1,
    icon: "file",
  });
  const own = "explorer@alice/page-1";
  const models: Record<string, object> = {
    explorer: {
      mode: "tree",
      total: 5000,
      offset: 0,
      selectedIndex: -1,
      labels: {},
      rows: [row(0)],
    },
    [own]: { window: { start: 0, count: 1 }, offset: 0, rows: [row(0)] },
  };
  const listeners = new Set<() => void>();
  const run = vi.fn(async (_surface: string, _action: unknown) => undefined);
  const client = {
    model: (id: string) => models[id] ?? {},
    surfaceIds: () => Object.keys(models),
    run,
    onChange: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  const props = { client, surfaceId: "explorer", props: {}, node: {} } as unknown as ComponentProps;
  render(<FilesTree {...props} />);
  const scrolls = () =>
    run.mock.calls
      .filter(([, a]) => (a as { name: string }).name === "scroll")
      .map(([surface]) => surface);
  expect(scrolls()).toContain(own);
  // the connection ended: its window is gone; the same rows are needed, now of the explorer
  delete models[own];
  act(() => {
    for (const l of listeners) l();
  });
  expect(scrolls().at(-1)).toBe("explorer");
});

// A long list scrolled faster than its rows come (statewalker-platform#1137).
it("draws a stand-in for each row on its way, and asks for one window at a time, the newest", async () => {
  const file = (index: number) => ({
    ...{ index, uri: `resource://notes/${index}.md`, name: `${index}.md` },
    ...{ kind: "file", depth: 0, icon: "file" },
  });
  const model = {
    ...{ mode: "tree", total: 3000, offset: 0, selectedIndex: -1, selection: [], labels: TOOLS },
    rows: Array.from({ length: 200 }, (_, i) => file(i)),
  };
  const answers: (() => void)[] = [];
  const asks: { start: number; count: number }[] = [];
  const client = {
    model: () => model,
    surfaceIds: () => ["explorer"],
    run: (_: string, a: { name: string; context: { start: number; count: number } }) => {
      if (a.name !== "scroll") return Promise.resolve();
      asks.push(a.context);
      return new Promise<void>((r) => answers.push(r));
    },
    onChange: () => () => {},
  };
  const page = document.scrollingElement as HTMLElement;
  Object.defineProperty(page, "clientHeight", { value: 560, configurable: true });
  let top = 0;
  const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
    this: Element,
  ) {
    const y = this.getAttribute("role") === "tree" ? -top : 0;
    return { top: y, left: 0, bottom: 0, right: 0, width: 0, height: 0, x: 0, y } as DOMRect;
  });
  const props = { client, surfaceId: "explorer", props: {}, node: {} } as unknown as ComponentProps;
  const { container } = render(<FilesTree {...props} />);
  const waiting = () => container.querySelectorAll("[data-waiting]").length;
  const scrollTo = (row: number) =>
    act(async () => {
      top = row * 28;
      fireEvent.scroll(page);
    });
  await scrollTo(0);
  expect(waiting()).toBe(0);
  for (const row of [500, 1000, 1500, 2000]) await scrollTo(row);
  // in view: 20 rows and the one cut at the end
  expect(waiting()).toBe(21);
  expect(asks.map((a) => a.start)).toEqual([500 - 120]);
  await act(async () => answers[0]?.());
  expect(asks.map((a) => a.start)).toEqual([500 - 120, 2000 - 120]);
  rect.mockRestore();
});

// Loaded in a tab behind another, as the page's tabs are (the content of one behind is in no
// document): its list followed the window, never its panel, and ended after the first rows.
it("follows the panel it is in once its tab comes to the front", async () => {
  const told: (() => void)[] = [];
  const observer = vi.spyOn(globalThis, "ResizeObserver").mockImplementation(function (
    this: unknown,
    changed: ResizeObserverCallback,
  ) {
    told.push(() => changed([], {} as ResizeObserver));
    return { observe() {}, unobserve() {}, disconnect() {} } as never;
  } as never);
  const rows = Array.from({ length: 100 }, (_, index) => ({
    ...{ index, uri: `resource://notes/${index}.md`, name: `${index}.md` },
    ...{ kind: "file", depth: 0, icon: "file" },
  }));
  const model = {
    ...{ mode: "tree", total: 100, offset: 0, selectedIndex: -1, selection: [], labels: TOOLS },
    rows,
  };
  const client = {
    ...{ model: () => model, surfaceIds: () => ["explorer"] },
    ...{ run: async () => undefined, onChange: () => () => {} },
  };
  const panel = document.createElement("div");
  panel.style.overflowY = "auto";
  Object.defineProperty(panel, "clientHeight", { value: 280 });
  let top = 0;
  const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
    this: Element,
  ) {
    const y = this.getAttribute("role") === "tree" ? -top : 0;
    return { top: y, left: 0, bottom: 0, right: 0, width: 0, height: 0, x: 0, y } as DOMRect;
  });
  const props = { client, surfaceId: "explorer", props: {}, node: {} } as unknown as ComponentProps;
  render(<FilesTree {...props} />, { container: panel });
  // its tab comes to the front
  document.body.append(panel);
  await act(async () => {
    for (const tell of told) tell();
  });
  await act(async () => {
    top = 90 * 28;
    fireEvent.scroll(panel);
  });
  expect(panel.textContent).toContain("99.md");
  expect(panel.textContent).not.toContain("50.md");
  panel.remove();
  rect.mockRestore();
  observer.mockRestore();
});
