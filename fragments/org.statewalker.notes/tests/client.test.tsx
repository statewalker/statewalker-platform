// @vitest-environment jsdom
// The notes fragment's client half (statewalker/statewalker-root#831, N11): a component of its own,
// NoteEditor (CodeMirror), registered into the page's renderer; the view's tab is its view type's.

import { existsSync } from "node:fs";
import { join } from "node:path";
import type { DocumentOutline, EditorTool } from "@statewalker/core.sdk/client";
import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { activate, NoteEditor, start } from "../client/client.js";
import { LinksOf, LinksOfNote } from "../client/links.js";
import { layOut, MapOf } from "../client/map.js";
import { TagsOf } from "../client/tags.js";
import { ListLinks, ListMentions, ListTagged, ListTags, NOTES_TYPE } from "../src/api.js";
import fragment from "../src/index.js";

// jsdom has none
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

/** What the view told the page of its document. */
const told = vi.hoisted(() => ({
  tools: [] as readonly EditorTool[],
  outline: undefined as DocumentOutline | undefined,
}));
const opened = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@statewalker/core.shell.browser", async (real) => ({
  ...(await real<object>()),
  openFile: opened,
  useDocument: (_id: string, document: typeof told) => void Object.assign(told, document),
}));

it("is the client half the fragment declares, and in the package", () => {
  const source = fragment.client?.source ?? "";
  expect(source).toBe("../client/client.tsx");
  expect(existsSync(join(import.meta.dirname, "../src", source))).toBe(true);
});

it("registers NoteEditor, and leaves the notes view's tab to its view type", () => {
  const component = vi.fn();
  const surface = vi.fn();
  activate({ define: vi.fn(), component, surface } as never);
  expect(component).toHaveBeenCalledWith("NoteEditor", NoteEditor);
  expect(surface).not.toHaveBeenCalled();
});

it("the notes view's type gives its tab's title and icon", () => {
  const type = fragment.contributes?.find((c) => c.kind === "viewType" && c.type === NOTES_TYPE);
  expect(type).toMatchObject({ title: "Notes", icon: "notebook-pen" });
});

it("adds what is written with its button, then empties itself; refused, it keeps it", async () => {
  const client = new ClientStub("test");
  const run = vi.spyOn(client, "run");
  run.mockResolvedValueOnce({ accepted: false, refusal: "not-writable", detail: "add" });
  run.mockResolvedValue({ accepted: true, seq: 1 });
  const props = { client, surfaceId: "notes", props: {}, node: {} } as never;
  render(<NoteEditor {...(props as Parameters<typeof NoteEditor>[0])} />);
  const editor = document.querySelector(".cm-content") as HTMLElement;
  expect(editor).toBeTruthy();
  const add = screen.getByRole("button", { name: "Add" });
  // nothing written: nothing to add
  expect((add as HTMLButtonElement).disabled).toBe(true);
  // typed: CodeMirror takes it through its view
  const { EditorView } = await import("@codemirror/view");
  const view = EditorView.findFromDOM(document.querySelector(".cm-editor") as HTMLElement);
  await act(async () => view?.dispatch({ changes: { from: 0, insert: "buy bread" } }));
  fireEvent.click(add);
  expect(run).toHaveBeenCalledWith("notes", { name: "add", context: { text: "buy bread" } });
  await act(async () => {});
  expect(view?.state.doc.toString()).toBe("buy bread");
  // the keys of it, which a line beside the button names (statewalker-platform#1164)
  await act(async () => fireEvent.keyDown(editor, { key: "Enter", ctrlKey: true }));
  expect(view?.state.doc.toString()).toBe("");
});

it("its menus write, format and run what others offer; its outline goes to a note", async () => {
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockReturnValue({
    notes: [
      { id: "1", text: "# Shopping\n\nbuy bread" },
      { id: "2", text: "\n- call Ada" },
    ],
    actions: [{ key: "x#0", title: "Count" }],
  } as never);
  const run = vi.spyOn(client, "run").mockResolvedValue(undefined as never);
  const props = { client, surfaceId: "tools", props: {}, node: {} } as unknown as ComponentProps;
  const { container } = render(
    <section data-surface="tools">
      <NoteEditor {...props} />
      <p data-variant="body">Shopping</p>
      <p data-variant="body">call Ada</p>
    </section>,
  );
  // jsdom measures nothing
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  const tool = (id: string) => told.tools.find((t) => t.id === id);
  expect(tool("save")).toMatchObject({ label: "Add Note", menu: "file", enabled: false });
  const { EditorView } = await import("@codemirror/view");
  const view = EditorView.findFromDOM(container.querySelector(".cm-editor") as HTMLElement);
  await act(async () => view?.dispatch({ changes: { from: 0, insert: "milk" } }));
  await act(async () => tool("heading-2")?.run?.());
  await act(async () => tool("save")?.run?.());
  expect(run).toHaveBeenLastCalledWith("tools", { name: "add", context: { text: "## milk" } });
  tool("action-x#0")?.run?.();
  expect(run).toHaveBeenLastCalledWith("tools", { name: "action", context: { key: "x#0" } });
  expect(told.outline?.entries.map((e) => e.label)).toEqual(["Shopping", "call Ada"]);
  const shown = vi.fn();
  Element.prototype.scrollIntoView = function () {
    shown(this.textContent);
  };
  told.outline?.go("2");
  expect(shown).toHaveBeenCalledWith("call Ada");
});

it("the Links panel shows the links of the note worked in, and opens one", async () => {
  const client = new ClientStub("test");
  const answers: Record<string, unknown> = {
    [ListLinks.id]: {
      backlinks: [{ uri: "resource://w/My%231.md", line: 3, text: "see [a](a.md)" }],
      links: [
        { href: "b.md", uri: "resource://w/b.md", line: 1, text: "", exists: true },
        { href: "no.md", uri: "resource://w/no.md", line: 1, text: "", exists: false },
      ],
    },
    [ListMentions.id]: { mentions: [], more: true },
  };
  const run = vi.fn(async (id: string) => answers[id]);
  start({ run } as never);
  const panel = (file?: string) => <LinksOf client={client} surfaceId="links" file={file} />;
  const { rerender } = render(panel());
  screen.getByText("Open a Markdown note to see what links to it.");
  const uri = "resource://w/a.md";
  rerender(panel(uri));
  await screen.findByText("My#1");
  screen.getByText("see a");
  screen.getByText("Not found");
  // nobody looked for the mentions yet
  expect(run.mock.calls).toEqual([[ListLinks.id, { uri }]]);
  fireEvent.click(screen.getByText("Named without a link"));
  await screen.findByText("There may be more.");
  fireEvent.click(screen.getByText("b"));
  // in the note's own tab, or a new one: the shell's
  expect(opened).toHaveBeenCalledWith("resource://w/b.md");
  rerender(panel("resource://w/pic.png"));
  screen.getByText("Open a Markdown note to see what links to it.");
});

it("the Tags panel shows a project's tags as a tree, and the notes of an open one", async () => {
  const client = new ClientStub("test");
  const answers: Record<string, unknown> = {
    [ListTags.id]: {
      tags: [
        { tag: "Roof", notes: 3 },
        { tag: "roof/slate", notes: 1 },
      ],
      more: false,
    },
    [ListTagged.id]: {
      places: [{ uri: "resource://w/b.md", line: 1, text: "the #roof" }],
      more: false,
    },
  };
  const run = vi.fn(async (id: string) => answers[id]);
  start({ run } as never);
  const panel = (file?: string) => <TagsOf client={client} surfaceId="tags" file={file} />;
  const { rerender } = render(panel());
  screen.getByText("Open a file to see the tags of its project.");
  rerender(panel("resource://w/a.txt"));
  fireEvent.click(await screen.findByText("Roof"));
  screen.getByText("slate");
  fireEvent.click(await screen.findByText("the #roof"));
  expect(opened).toHaveBeenLastCalledWith("resource://w/b.md");
  expect(run.mock.calls).toEqual([
    [ListTags.id, { uri: "resource://w/a.txt" }],
    [ListTagged.id, { uri: "resource://w/a.txt", tag: "Roof" }],
  ]);
  // nothing worked in: the tags stay
  rerender(panel());
  screen.getByText("slate");
});

it("the map draws the notes around the one worked in, and opens one by click or key", async () => {
  const client = new ClientStub("test");
  const uri = (name: string) => `resource://w/${name}.md`;
  const map = {
    notes: [
      { uri: uri("a"), steps: 0 },
      { uri: uri("b"), steps: 1 },
      { uri: uri("c"), steps: 2 },
    ],
    links: [
      { from: 0, to: 1 },
      { from: 1, to: 2 },
    ],
    more: false,
  };
  start({ run: async () => map } as never);
  render(<MapOf client={client} surfaceId="map" file={uri("a")} />);
  const b = await screen.findByRole("link", { name: "b" });
  const c = screen.getByRole("link", { name: "c" });
  expect(screen.queryByRole("link", { name: "a" })).toBeNull();
  expect([b, c].map((n) => n.getAttribute("tabindex"))).toEqual(["0", "-1"]);
  fireEvent.click(c);
  expect(opened).toHaveBeenLastCalledWith(uri("c"));
  b.focus();
  fireEvent.keyDown(b, { key: "ArrowRight" });
  expect(document.activeElement).toBe(c);
  fireEvent.keyDown(c, { key: "ArrowRight" });
  expect(document.activeElement).toBe(b);
  fireEvent.keyDown(b, { key: "Enter" });
  expect(opened).toHaveBeenLastCalledWith(uri("b"));
});

it("no two notes of a map are drawn on one another, however many there are", () => {
  for (const [near, far] of [
    [1, 0],
    [5, 5],
    [59, 0],
    [1, 58],
    [20, 39],
  ] as const) {
    const notes = [
      { uri: "a", steps: 0 },
      ...Array.from({ length: near }, () => ({ uri: "b", steps: 1 })),
      ...Array.from({ length: far }, () => ({ uri: "c", steps: 2 })),
    ];
    const links = [
      ...Array.from({ length: near }, (_, i) => ({ from: 0, to: i + 1 })),
      ...Array.from({ length: far }, (_, i) => ({ from: (i % near) + 1, to: near + i + 1 })),
    ];
    const { spots, size } = layOut({ notes, links });
    for (const [i, a] of spots.entries()) {
      expect(Math.max(Math.abs(a.x), Math.abs(a.y))).toBeLessThan(size / 2);
      for (const b of spots.slice(0, i))
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(20);
    }
  }
});

it("draws the links of the note its view is of, whatever is worked in", async () => {
  const client = new ClientStub("test");
  const uri = "resource://w/a.md";
  vi.spyOn(client, "model").mockReturnValue({ uri, rev: 1 } as never);
  const run = vi.fn(async () => ({ backlinks: [], links: [] }));
  start({ run } as never);
  const props = { client, surfaceId: "x", props: {}, node: {} } as never as ComponentProps;
  render(<LinksOfNote {...props} />);
  await screen.findByText("Links to this note");
  expect(run).toHaveBeenCalledWith(ListLinks.id, { uri });
});
