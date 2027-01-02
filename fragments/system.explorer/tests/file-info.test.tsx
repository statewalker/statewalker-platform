// @vitest-environment jsdom
// What other fragments know about files, as the explorer draws it: the page asks as its member
// about the rows it shows, again when the model's `info` changes and at most four times a second;
// a row shows its heaviest status and the work under way, File Properties everything.

import { DIALOGS_VIEW_PREFIX } from "@statewalker/system.workbench/api";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentType } from "react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

const run = vi.hoisted(() => vi.fn());
vi.mock("@statewalker/core.shell.browser/connection", async (original) => ({
  ...(await original<object>()),
  run,
}));

import { pageThumbnails } from "@statewalker/core.shell.browser";
import { readsContent } from "../client/content.js";
import { FileDetails, RowInfo } from "../client/file-info.js";
import { FilePanel, FilesTree } from "../client/files-components.js";

const A = "resource://notes/a.md";
const B = "resource://notes/b.md";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  Element.prototype.scrollIntoView ??= () => {};
  if (!document.scrollingElement)
    Object.defineProperty(document, "scrollingElement", { value: document.documentElement });
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never;
});

/** What the runtime answers about files, and the actions it offers. */
let known: object[] = [];
let actions: object[] = [];
const asked = () =>
  run.mock.calls.filter(([c]) => c.id === "system.files/info").map(([, a]) => a.uris);

beforeEach(() => {
  vi.useFakeTimers();
  known = [
    {
      uri: A,
      statuses: [
        {
          severity: "conflict",
          word: "Conflict",
          text: "Two versions of it differ.",
          run: { title: "Resolve", command: "t/resolve", args: { uri: A } },
        },
        { severity: "ok", word: "Saved", text: "Its newest version is saved." },
      ],
      fields: [{ id: "owner", title: "Owner", value: "Ann", column: true }],
    },
  ];
  actions = [];
  run.mockImplementation(async (c: { id: string }) =>
    c.id === "system.files/info" ? { files: known } : { actions },
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  run.mockReset();
});

const settle = (ms = 60) => act(() => vi.advanceTimersByTimeAsync(ms));

/** `level`: what the page's member may do, as their own view says it. */
function shown(
  Component: ComponentType<ComponentProps>,
  model: Record<string, unknown>,
  level?: string,
) {
  const mine = `${DIALOGS_VIEW_PREFIX}bob`;
  const listeners = new Set<() => void>();
  const sent = vi.fn(async (_surface: string, _action: unknown) => undefined);
  const client = {
    model: (id: string) => (id === mine ? { level } : model),
    surfaceIds: () => ["view", ...(level ? [mine] : [])],
    run: sent,
    onChange: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  const props = { client, surfaceId: "view", props: {}, node: {} } as unknown as ComponentProps;
  const view = render(<Component {...props} />);
  const update = (patch: object) => {
    Object.assign(model, patch);
    view.rerender(<Component {...props} />);
  };
  const ran = () =>
    sent.mock.calls
      .map(([, a]) => a as unknown as { name: string; context: Record<string, unknown> })
      .filter((a) => a.name === "run")
      .map(({ context: { page: _, ...rest } }) => rest);
  const acted = () =>
    sent.mock.calls.map(([, a]) => {
      const { name, context } = a as { name: string; context: Record<string, unknown> };
      const { page: _, ...rest } = context;
      return { name, ...rest };
    });
  const where = () => sent.mock.calls.map(([surface]) => surface);
  return { update, ran, acted, where };
}

const row = (uri: string, index = 0) => ({
  index,
  uri,
  name: uri.split("/").pop(),
  kind: "file",
  depth: 1,
  icon: "file",
});
const tree = (info = "1") =>
  shown(FilesTree, {
    mode: "tree",
    total: 2,
    offset: 0,
    selectedIndex: -1,
    labels: {},
    selection: [A],
    rows: [row(A), row(B, 1)],
    info,
  });
const panel = (more: Record<string, unknown> = {}) =>
  shown(FilePanel, {
    folder: "resource://notes",
    rows: [row(A), row(B)],
    selection: [A, B],
    info: "1",
    ...more,
  });

it("shows a row's heaviest status, and lists them all with their commands", async () => {
  const { ran } = tree();
  await settle();
  expect(asked()).toEqual([[A, B]]);
  const badge = screen.getByRole("button", { name: "a.md: Conflict" });
  expect(screen.queryByText("Saved")).toBeNull();
  fireEvent.click(badge);
  await settle();
  expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual([
    "Two versions of it differ.Resolve",
    "Its newest version is saved.",
  ]);
  fireEvent.click(screen.getAllByRole("menuitem")[0] as HTMLElement);
  expect(ran()).toEqual([{ command: "t/resolve", args: { uri: A } }]);
});

it("Ctrl+clicks in a panel each say their file, not the selection the page last heard of", async () => {
  const { acted } = shown(FilePanel, {
    folder: "resource://notes",
    rows: [row(A), row(B)],
    selection: [],
  });
  // both before the runtime answers the first
  for (const line of screen.getAllByRole("row").slice(-2)) fireEvent.click(line, { ctrlKey: true });
  await settle();
  expect(acted()).toEqual([
    { name: "toggle", uri: A },
    { name: "toggle", uri: B },
  ]);
});

it("asks nothing while no fragment has anything to say", async () => {
  tree("");
  await settle(1000);
  expect(run).not.toHaveBeenCalled();
});

it("asks again when something changed, at most four times a second", async () => {
  const { update } = tree();
  await settle();
  for (let i = 2; i < 12; i++) {
    update({ info: String(i) });
    await settle(50);
  }
  expect(asked().length).toBeLessThanOrEqual(4);
  known = [];
  update({ info: "last" });
  await settle(300);
  expect(screen.queryByRole("button", { name: "a.md: Conflict" })).toBeNull();
});

it("shows work once it lasts, with how far it is", async () => {
  known = [
    { uri: A, statuses: [], fields: [], progress: { label: "Building", done: 1, total: 4 } },
    { uri: B, statuses: [], fields: [], progress: { label: "Indexing" } },
  ];
  tree();
  await settle();
  await settle(300);
  expect(screen.queryByRole("progressbar")).toBeNull();
  await settle(400);
  expect(screen.getByRole("progressbar", { name: "Building" }).getAttribute("aria-valuenow")).toBe(
    "25",
  );
  expect(screen.getByText("25%", { exact: false })).toBeTruthy();
  expect(screen.getByRole("progressbar", { name: "Indexing" }).hasAttribute("aria-valuenow")).toBe(
    false,
  );
});

it("adds a column for a field that asks for one", async () => {
  panel();
  await settle();
  expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toContain("Owner");
  expect(screen.getByText("Ann")).toBeTruthy();
});

it("offers the actions on the whole selection in the context menu", async () => {
  actions = [{ title: "Compare", command: "t/compare", args: { uris: [A, B] } }];
  const { ran } = panel();
  await settle();
  fireEvent.contextMenu(screen.getByText("a.md"));
  await settle();
  expect(run).toHaveBeenLastCalledWith(
    expect.objectContaining({ id: "system.files/actions-for" }),
    { uris: [A, B] },
  );
  fireEvent.click(screen.getByRole("menuitem", { name: "Compare" }));
  expect(ran()).toEqual([{ command: "t/compare", args: { uris: [A, B] } }]);
});

/** The context menu's entries, once the page had `wait` ms, on a tree of these groups. */
async function entriesAfter(wait: number) {
  panel({
    menuGroups: [{ id: "open" }, { id: "change" }, { id: "about" }],
    menu: [
      { command: "t/open", title: "Open", group: "open" },
      { command: "t/rename", title: "Rename…", group: "change" },
      { command: "t/about", title: "Properties", group: "about" },
    ],
  });
  await settle();
  fireEvent.contextMenu(screen.getByText("a.md"));
  await settle(wait);
  return screen.queryAllByRole("menuitem").map((i) => i.textContent);
}
const OFFERED = [
  { title: "Elsewhere", command: "t/other", group: "nowhere" },
  { title: "Older", command: "t/older" },
  { title: "Chart", command: "t/chart", group: "open" },
  { title: "Stage", command: "t/stage", group: "change", submenu: { title: "Git" } },
  { title: "Discard", command: "t/discard", group: "change", submenu: { title: "Git" } },
];

it("puts each offered action in the group it names, the others at the menu's end", async () => {
  actions = OFFERED;
  expect(await entriesAfter(50)).toEqual([
    ...["Open", "Chart", "Rename…", "Git", "Properties", "Elsewhere", "Older"],
  ]);
});

it("opens the menu without waiting long, what comes later at its end", async () => {
  run.mockImplementation(async (c: { id: string }) => {
    if (c.id === "system.files/info") return { files: known };
    await new Promise((r) => setTimeout(r, 1000));
    return { actions: OFFERED.slice(2, 3) };
  });
  expect(await entriesAfter(100)).toEqual([]);
  const own = ["Open", "Rename…", "Properties"];
  const entries = () => screen.getAllByRole("menuitem").map((i) => i.textContent);
  await settle(150);
  expect(entries()).toEqual(own);
  await settle(1000);
  expect(entries()).toEqual([...own, "Chart"]);
});

it("shows the marks and the words as the name leaves place, a sign always", () => {
  const info = {
    uri: A,
    statuses: [{ severity: "changed", word: "Changed", text: "It changed.", sign: "M" }],
    fields: [],
    marks: [{ icon: "git-branch", title: "On main", text: "main", lines: [], actions: [] }],
  } as never;
  const at = (room: number) => {
    const { container, unmount } = render(
      <RowInfo info={info} name="a.md" room={room} statuses={{ show() {}, run() {} }} />,
    );
    const mark = container.querySelector("[data-mark] span");
    const shown = [
      !!container.querySelector("[data-sign=M]"),
      !!container.querySelector("[data-mark]"),
      !!mark && !mark.classList.contains("sr-only"),
    ];
    unmount();
    return shown;
  };
  expect([0, 45, 200].map(at)).toEqual([
    [true, false, false],
    [true, true, false],
    [true, true, true],
  ]);
});

it("leaves out of the rows what is told in the details alone", async () => {
  const mark = { icon: "git-branch", title: "On main", detail: true, lines: [], actions: [] };
  known = [
    {
      uri: A,
      statuses: [
        { severity: "changed", word: "Changed", text: "It changed.", sign: "M", detail: true },
      ],
      fields: [],
      marks: [mark],
    },
  ];
  tree();
  await settle();
  expect(screen.queryByRole("button", { name: /^a\.md: / })).toBeNull();
  shown(FileDetails, { uri: A, title: "a.md", info: "1" });
  await settle();
  expect(screen.getByText("It changed.")).toBeTruthy();
  expect(screen.getByText("On main")).toBeTruthy();
});

/** File Info of `a.md`, opened from the panel's context menu by a member of `level`. */
async function fileInfo(level?: string) {
  const about = {
    uri: A,
    name: "a.md",
    icon: "file",
    file: true,
    lines: [{ title: "Size", value: "7 B" }],
    labels: { open: "Open", copyPath: "Copy Path" },
  };
  run.mockImplementation(async (c: { id: string }) =>
    c.id === "system.explorer/file-info"
      ? about
      : c.id === "system.files/info"
        ? { files: known }
        : { actions },
  );
  const view = shown(
    FilePanel,
    {
      folder: "resource://notes",
      rows: [row(A)],
      selection: [A],
      info: "1",
      menu: [{ command: "system.explorer/file-info", title: "File Properties", icon: "info" }],
    },
    level,
  );
  await settle();
  fireEvent.contextMenu(screen.getByText("a.md"));
  await settle();
  fireEvent.click(screen.getByRole("menuitem", { name: "File Properties" }));
  await settle(); // the file's own lines, then what others know of it
  await settle(300);
  return view;
}

it("shows all there is to know of a file over the list, from its context menu", async () => {
  const { ran } = await fileInfo();
  const dialog = screen.getByRole("dialog", { name: "a.md" });
  expect(dialog.textContent).toContain("Size7 B");
  expect(dialog.textContent).toContain("Two versions of it differ.");
  expect(ran()).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  expect(ran()).toEqual([{ command: "system.files/open", args: { uri: A } }]);
  await settle();
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("closes File Info by a press outside it, also after one inside", async () => {
  await fileInfo();
  fireEvent.pointerDown(screen.getByText("7 B"));
  const overlay = document.querySelector("[data-state=open]:not([role=dialog])") as HTMLElement;
  fireEvent.pointerDown(overlay);
  fireEvent.click(overlay);
  await settle();
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("offers in File Info only what its member may run, by their own view", async () => {
  const { ran, where } = await fileInfo("read");
  expect(screen.queryByRole("button", { name: "Open" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Copy Path" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Resolve" }));
  expect(ran()).toEqual([{ command: "t/resolve", args: { uri: A } }]);
  expect(where()).toEqual([`${DIALOGS_VIEW_PREFIX}bob`]);
});

it("tells everything in File Properties", async () => {
  const { ran } = shown(FileDetails, { uri: A, title: "a.md", info: "1" });
  await settle();
  expect(screen.getByText("Its newest version is saved.")).toBeTruthy();
  expect(screen.getByText("Owner").nextElementSibling?.textContent).toBe("Ann");
  fireEvent.click(screen.getByRole("button", { name: "Resolve" }));
  expect(ran()).toEqual([{ command: "t/resolve", args: { uri: A } }]);
});

it("keeps a preview on screen while other files change, and reads it at most once a second", async () => {
  let images = 0;
  URL.createObjectURL = () => `blob:${++images}`;
  URL.revokeObjectURL = () => {};
  let reads = 0;
  readsContent(async () => {
    reads++;
    await new Promise((done) => setTimeout(done, 50));
    return new Uint8Array(9);
  });
  known = [{ uri: A, statuses: [], fields: [], preview: { uri: A, mime: "image/png" } }];
  const { update } = shown(FileDetails, { uri: A, title: "a.png", info: "1.0" });
  await settle(); // what is known, then the bytes
  await settle(200);
  const image = () => screen.queryByRole("img")?.getAttribute("src");
  expect(image()).toBe("blob:1");
  // a job on another file: the bytes are not read again
  for (let i = 1; i <= 8; i++) {
    update({ info: `1.${i}` });
    await settle(250);
    expect(image()).toBe("blob:1");
  }
  expect(reads).toBe(1);
  // files being written: the image stays until its next version is there
  for (let i = 2; i <= 9; i++) {
    update({ info: `${i}.8` });
    await settle(250);
    expect(image()).toBeTruthy();
  }
  expect(reads).toBeGreaterThan(1);
  expect(reads).toBeLessThanOrEqual(4);
});

it("shows files in sight by their thumbnails, drawn once for each version of a file", async () => {
  const seen: ((entries: object[]) => void)[] = [];
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(told: (entries: object[]) => void) {
        seen.push(told);
      }
      observe() {}
      disconnect() {}
    },
  );
  URL.createObjectURL = () => "blob:picture";
  URL.revokeObjectURL = () => {};
  const read = vi.fn(async () => new Uint8Array(9));
  readsContent(read);
  const drawn = vi.fn(async (bytes: Uint8Array) => (bytes.length === 9 ? new Blob() : undefined));
  pageThumbnails.add("application/x-test", drawn);
  known = [A, B].map((uri) => ({
    uri,
    statuses: [],
    fields: [],
    preview: { uri, mime: "application/x-test" },
  }));
  const rows = [
    { ...row(A), rev: "1" },
    { ...row(B), rev: "1" },
  ];
  const { update } = shown(FilePanel, {
    folder: "resource://notes",
    look: "thumbnails",
    rows,
    info: "1",
  });
  await settle();
  expect(run).toHaveBeenLastCalledWith(expect.anything(), { uris: [A], detailed: true });
  expect(read).not.toHaveBeenCalled();
  const scroll = async (inSight: boolean) => {
    act(() => seen[0]?.([{ isIntersecting: inSight }]));
    await settle();
  };
  const pictures = () => document.querySelectorAll("img[src='blob:picture']").length;
  await scroll(true);
  expect(read.mock.calls).toEqual([[A]]);
  expect(pictures()).toBe(1);
  await scroll(false);
  expect(pictures()).toBe(0);
  await scroll(true);
  expect(pictures()).toBe(1);
  expect(drawn).toHaveBeenCalledTimes(1);
  update({ rows: [{ ...row(A), rev: "2" }, rows[1]] });
  await settle();
  expect(drawn).toHaveBeenCalledTimes(2);
  // one that never ends is told to stop, and its file keeps its icon
  let stopped = false;
  pageThumbnails.add("application/x-test", (_, { signal }) => {
    signal.addEventListener("abort", () => {
      stopped = true;
    });
    return new Promise(() => {});
  });
  update({ rows: [{ ...row(A), rev: "3" }, rows[1]] });
  await settle(11_000);
  expect(stopped).toBe(true);
  expect(pictures()).toBe(0);
  vi.unstubAllGlobals();
});

it("a mark is an icon whose box names the other folder, runs its commands, and leaves the row alone", async () => {
  known = [
    {
      uri: A,
      statuses: [],
      fields: [],
      marks: [
        {
          icon: "arrow-left-right",
          title: "Synchronized with Cloud",
          lines: [
            { title: "With", value: "Cloud/docs", run: { command: "t/reveal", args: { uri: B } } },
            { title: "Last checked", time: Date.UTC(2026, 0, 5, 12) },
          ],
          actions: [{ title: "Synchronize Now", command: "t/sync", args: { uri: A } }],
        },
      ],
    },
  ];
  const { ran } = tree();
  await settle();
  const icon = screen.getByRole("button", { name: "a.md: Synchronized with Cloud" });
  expect(screen.queryByText("Cloud/docs")).toBeNull();
  fireEvent.click(icon);
  await settle();
  expect(screen.getByRole("dialog").textContent).toMatch(/Last checked.*2026/);
  fireEvent.click(screen.getByRole("button", { name: "Cloud/docs" }));
  await settle();
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(icon);
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Synchronize Now" }));
  expect(ran()).toEqual([
    { command: "t/reveal", args: { uri: B } },
    { command: "t/sync", args: { uri: A } },
  ]);
});
