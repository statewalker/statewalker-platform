// @vitest-environment jsdom
// The comparison of folders in jsdom: the tree of files with what each side did, its filters, and
// the versions of a file it opens.

import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { openedAt, pairOf, treeOf } from "../client/folder-tree.js";
import { FolderComparison, startFolders } from "../client/folders.js";
import { Compare, type ComparedFile, CompareFolders } from "../src/api.js";

const told = vi.hoisted(() => ({ ran: [] as unknown[] }));
vi.mock("@statewalker/core.shell.browser", async (original) => ({
  ...(await original<object>()),
  useDocument: () => {},
  runOn: (_client: unknown, _id: string, name: string, input: object) =>
    told.ran.push([name, input]),
}));
afterEach(() => {
  cleanup();
  told.ran = [];
});

const FILES: ComparedFile[] = [
  { path: "docs/a.md", state: "conflict", left: "changed", right: "changed" },
  { path: "docs/b.md", state: "same", left: "same", right: "same" },
  { path: "old/c.md", state: "deleted", left: "same", right: "deleted" },
  { path: "quiet/d.md", state: "same", left: "same", right: "same" },
  { path: "e.md", state: "changed", left: "changed", right: "changed", merges: true },
];
const model = {
  left: "resource://p/mine",
  base: "resource://p/doc",
  right: "resource://p/theirs",
  folders: ["resource://p/doc", "resource://p/mine", "resource://p/theirs"],
  rev: 1,
};
let views = 0;
function show(m: object = model, files = FILES) {
  const run = vi.fn(async (id: string, args: { paths?: string[] }) => {
    if (id !== CompareFolders.id) return {};
    // the bytes of one file are read later
    const late = (f: ComparedFile) => (args.paths || f.path !== "e.md" ? f : { path: f.path });
    const of = args.paths ? files.filter((f) => args.paths?.includes(f.path)) : files;
    return { files: of.map(late), same: 0, ignored: 2 };
  });
  startFolders({ run } as never);
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockImplementation((() => m) as never);
  render(
    <FolderComparison
      {...({ client, surfaceId: `f${++views}`, props: {}, node: {} } as unknown as ComponentProps)}
    />,
  );
  return run;
}
const items = () => screen.getAllByRole("treeitem").map((e) => e.getAttribute("data-value"));

test("the tree shows what each side did; folders with a change are open", async () => {
  const run = show();
  await screen.findByText("e.md");
  await waitFor(() => expect(run).toHaveBeenCalledTimes(2));
  expect(run.mock.calls[1]?.[1].paths).toEqual(["e.md"]);
  expect(items()).toEqual([
    "docs/",
    "docs/a.md",
    "docs/b.md",
    "old/",
    "old/c.md",
    "quiet/",
    "e.md",
  ]);
  expect(screen.getAllByRole("img", { name: /^Conflict/ })).toHaveLength(2);
  expect(screen.getByRole("img", { name: "Right: deleted" }).textContent).toBe("D");
  await screen.findByRole("img", { name: /git would merge it/ });
  expect(screen.getByText("Left out, as .gitignore says: 2")).toBeTruthy();
  fireEvent.click(screen.getByText("quiet"));
  await screen.findByText("d.md");
  fireEvent.click(screen.getByRole("button", { name: /^Conflicts/ }));
  await waitFor(() => expect(items()).toEqual(["docs/", "docs/a.md"]));
});

test("of two folders, a file that one of them has alone is said to be only there", async () => {
  show({ ...model, base: "", folders: [model.left, model.right] }, [
    { path: "a.md", state: "new", left: "new" },
    { path: "b.md", state: "deleted", left: "deleted" },
    { path: "c.md", state: "changed", left: "changed" },
  ] as ComparedFile[]);
  expect((await screen.findByText("a.md")).closest("[role=treeitem]")?.textContent).toBe(
    "a.mdonly in mine",
  );
  expect(screen.getByText("only in theirs")).toBeTruthy();
  expect(screen.getByText("b.md").className).not.toContain("line-through");
  expect(screen.getByRole("button", { name: /^Only in theirs/ }).textContent).toBe(
    "Only in theirs1",
  );
  expect(document.body.textContent).not.toMatch(/deleted|new/i);
});

test("a file opens the two versions that tell most, or the pair chosen", async () => {
  const run = show();
  fireEvent.click(await screen.findByText("c.md"));
  const sides = () => {
    const [id, args] = run.mock.calls.at(-1) as unknown as [string, Record<string, object>];
    expect(id).toBe(Compare.id);
    return [args.before, args.after];
  };
  expect(sides()).toEqual([
    { uri: "resource://p/doc/old/c.md", label: "doc" },
    { uri: "resource://p/theirs/old/c.md", label: "theirs" },
  ]);
  fireEvent.contextMenu(screen.getByText("a.md"));
  fireEvent.click(await screen.findByRole("menuitem", { name: "Base and left" }));
  expect(sides()).toMatchObject([
    { uri: "resource://p/doc/docs/a.md" },
    { uri: "resource://p/mine/docs/a.md" },
  ]);
});

test("a base chosen from the sides, where there was none, leaves its side to the third folder", async () => {
  const { base: _, ...sides } = model;
  show({ ...sides, base: "" });
  const trigger = await screen.findByRole("button", { name: /^Base/ });
  fireEvent.keyDown(trigger, { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: /mine/ }));
  expect(told.ran).toEqual([
    [
      "roles",
      { left: "resource://p/doc", right: "resource://p/theirs", base: "resource://p/mine" },
    ],
  ]);
});

test("a failure is said, and folders that are the same too", async () => {
  show(model, [FILES[1] as ComparedFile]);
  await screen.findByText("The folders are the same.");
  cleanup();
  startFolders({ run: async () => Promise.reject(new Error("Not a folder")) } as never);
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockImplementation((() => model) as never);
  render(<FolderComparison {...({ client, surfaceId: "g" } as unknown as ComponentProps)} />);
  await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Not a folder"));
});

test("the pair that tells most, and which folders are open at the start", () => {
  const pairs = FILES.map((f) => pairOf(f));
  expect(pairs).toEqual(["sides", "base-left", "base-right", "base-left", "sides"]);
  const tree = treeOf(FILES, "all");
  expect(tree.changed).toBe(3);
  expect(openedAt(tree)).toEqual(["docs", "old"]);
  expect(openedAt(tree, 1)).toEqual([]);
  expect(treeOf(FILES, "deleted").folders.map((f) => [f.path, f.state])).toEqual([
    ["old", "deleted"],
  ]);
});
