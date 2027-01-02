// @vitest-environment jsdom
// The wiki fragment's client half (statewalker/statewalker-platform#313; sandclaw's wiki-viewer):
// WikiViewer draws the viewer's data model with the shadcn kit: the ask form, the answer with its
// citations as chips, a cited section, and the saved answers and reports.

import { existsSync } from "node:fs";
import { join } from "node:path";
import type { DocumentOutline, EditorTool } from "@statewalker/core.sdk/client";
import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { activate, start, WikiAnswer, WikiViewer } from "../client/client.js";
import { WIKI_ANSWER, WIKI_VIEWER, wikiView } from "../src/api.js";
import fragment from "../src/index.js";

const WIKI_VIEW = wikiView("alice");

const opened = vi.hoisted(() => vi.fn());
/** What the viewer told the page of its document. */
const told = vi.hoisted(() => ({
  tools: [] as readonly EditorTool[],
  outline: undefined as DocumentOutline | undefined,
}));
vi.mock("@statewalker/core.shell.browser", async (original) => ({
  ...(await original<typeof import("@statewalker/core.shell.browser")>()),
  openFile: opened,
  useDocument: (_id: string, document: typeof told) => void Object.assign(told, document),
}));

// jsdom has none
globalThis.CSS ??= { escape: (s: string) => s } as unknown as typeof CSS;
afterEach(() => {
  document.body.innerHTML = "";
});

function clientWith(model: object) {
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockImplementation(((s: string) =>
    s === WIKI_VIEW ? model : undefined) as never);
  const run = vi.spyOn(client, "run").mockResolvedValue(undefined as never);
  const props = { client, surfaceId: WIKI_VIEW, props: {}, node: {} } as unknown as ComponentProps;
  return { props, run };
}

const labels = {
  all: "All wikis",
  question: "Ask the wikis",
  ask: "Ask",
  asking: "Searching the wikis…",
  answer: "Answer",
  saved: "Saved",
  save: "Save",
  keep: "Add to a Site…",
  sources: "Sources",
  show: "Show",
  open: "Open",
  delete: "Delete",
  reindex: "Index again",
  none: "No wiki yet",
  noSaved: "No saved answers or reports",
  empty: "Ask a question",
  report: "Report",
  answerKind: "Answer",
  lines: "lines {start}–{end}",
  page: "page {page}",
  slide: "slide {slide}",
  rows: "{sheet}, rows {start}–{end}",
  documents: "{count} documents",
  quoted: "Quoted",
  noSource: "No source",
  notCovered: "Documents not read: {count}. The answer says nothing of them.",
  unread: "Files not read: {count}",
  more: "and {count} more",
  scanned: "scanned?",
  protected: "protected by a password",
};
const wikis = [{ id: "notes/guide", uri: "resource://notes/guide", title: "guide", documents: 2 }];
const citation = {
  wiki: "notes/guide",
  uri: "resource://notes/guide/setup.md",
  path: "setup.md",
  section: "vector-index",
  title: "Vector index",
  startLine: 4,
  endLine: 5,
  snippet: "The vector index persists embeddings to disk.",
  cite: "[[/setup.md#vector-index]]",
};
const answer = {
  question: "Where?",
  text: "On disk [[/setup.md#vector-index]].",
  citations: [citation],
  mode: "model",
  at: 1,
};

it("is the client half the fragment declares; registers WikiViewer and the tab", () => {
  expect(fragment.client?.source).toBe("../client/client.tsx");
  expect(existsSync(join(import.meta.dirname, "../src", fragment.client?.source ?? ""))).toBe(true);
  const component = vi.fn();
  const surface = vi.fn();
  activate({ define: vi.fn(), component, surface } as never);
  expect(component).toHaveBeenCalledWith(WIKI_VIEWER, WikiViewer);
  expect(component).toHaveBeenCalledWith(WIKI_ANSWER, WikiAnswer);
  const info = surface.mock.calls[0]?.[0];
  expect(info).toMatchObject({ icon: "book-open", zone: "main" });
  expect(info.match(WIKI_VIEW)).toBe(true);
  expect(info.match("chat-session-alice-s1")).toBe(false);
});

it("draws an answer's Markdown, its citations as chips, and loads no picture", () => {
  const text =
    "**On disk** `index.bin` [[/setup.md#vector-index]]:\n\n- one [[/setup.md#vector-index]]\n- two [[/gone.md]]\n\n![x](https://a.example/p.png) <b>raw</b>";
  const { props, run } = clientWith({ labels, wikis, snapshots: [], answer: { ...answer, text } });
  const { container } = render(<WikiViewer {...props} />);
  const words = container.querySelector(".sw-markdown") as HTMLElement;
  expect(words.querySelector("strong")?.textContent).toBe("On disk");
  expect(words.querySelector("code")?.textContent).toBe("index.bin");
  expect([...words.querySelectorAll("li")].map((li) => li.textContent)).toEqual([
    "one 1",
    "two [[/gone.md]]",
  ]);
  expect(words.querySelector("img, b")).toBeNull();
  const chips = within(words).getAllByRole("button", { name: "[1] Vector index" });
  expect(chips).toHaveLength(2);
  fireEvent.click(chips[1] as HTMLElement);
  expect(run).toHaveBeenLastCalledWith(WIKI_VIEW, {
    name: "cite",
    context: { cite: citation.cite },
  });
});

it("asks the question typed, in the wiki picked (all by default)", () => {
  const { props, run } = clientWith({ labels, wikis, snapshots: [] });
  render(<WikiViewer {...props} />);
  expect(screen.getByText("Ask a question")).toBeTruthy();
  const box = screen.getByPlaceholderText("Ask the wikis");
  fireEvent.change(box, { target: { value: "Where are embeddings?" } });
  fireEvent.click(screen.getByRole("button", { name: "Ask" }));
  expect(run).toHaveBeenLastCalledWith(WIKI_VIEW, {
    name: "ask",
    context: { question: "Where are embeddings?", wiki: "" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Index again" }));
  expect(run).toHaveBeenLastCalledWith(WIKI_VIEW, { name: "reindex", context: {} });
});

it("reads the wikis again, as its member, when the runtime marks the view stale (#347)", () => {
  const { props, run } = clientWith({ labels, wikis, snapshots: [], stale: 2 });
  render(<WikiViewer {...props} />);
  expect(run).toHaveBeenCalledWith(WIKI_VIEW, { name: "wikis", context: {} });
});

it("draws the answer with its citations as chips: a chip shows the section, a source opens", () => {
  const { props, run } = clientWith({ labels, wikis, snapshots: [], answer });
  render(<WikiViewer {...props} />);
  expect(screen.getByText(/On disk/)).toBeTruthy();
  // the citation in the text is a numbered chip
  fireEvent.click(screen.getByRole("button", { name: "[1] Vector index" }));
  expect(run).toHaveBeenLastCalledWith(WIKI_VIEW, {
    name: "cite",
    context: { cite: "[[/setup.md#vector-index]]" },
  });
  const source = screen.getByRole("listitem");
  expect(within(source).getByText("setup.md · lines 4–5")).toBeTruthy();
  fireEvent.click(within(source).getByRole("button", { name: "Open" }));
  expect(opened).toHaveBeenLastCalledWith("resource://notes/guide/setup.md", {
    place: expect.objectContaining({ section: "vector-index", startLine: 4 }),
    newTab: false,
  });
  // with Ctrl or Command, in a new tab
  for (const key of [{ ctrlKey: true }, { metaKey: true }]) {
    fireEvent.click(within(source).getByRole("button", { name: "Open" }), key);
    expect(opened.mock.lastCall?.[1]).toMatchObject({ newTab: true });
  }
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(run).toHaveBeenLastCalledWith(WIKI_VIEW, { name: "save", context: {} });
});

it("offers to add the answer to a site where there may be one, never to a reader", () => {
  const button = () => screen.queryByRole("button", { name: "Add to a Site…" });
  const model = { labels, wikis, snapshots: [], answer };
  const { unmount } = render(<WikiViewer {...clientWith(model).props} />);
  expect(button()).toBeNull();
  unmount();
  const reader = render(
    <WikiViewer {...clientWith({ ...model, keeps: true, reader: true }).props} />,
  );
  expect(button()).toBeNull();
  reader.unmount();
  const { props, run } = clientWith({ ...model, keeps: true });
  render(<WikiViewer {...props} />);
  fireEvent.click(button() as HTMLElement);
  expect(run).toHaveBeenLastCalledWith(WIKI_VIEW, { name: "keep", context: {} });
  expect(told.tools.map((t) => t.id)).toEqual(["save", "keep", "reindex"]);
});

it("names the page, the slide, or the sheet and rows of a document's source", () => {
  const { startLine: _start, endLine: _end, ...cited } = citation;
  const at = (path: string, place: object) => ({
    ...cited,
    path,
    cite: `[[/${path}#x]]`,
    ...place,
  });
  const { props } = clientWith({
    labels,
    wikis,
    snapshots: [],
    answer: {
      ...answer,
      citations: [
        at("a.pdf", { page: 3 }),
        at("b.pptx", { slide: 2 }),
        at("c.xlsx", { sheet: "Costs", startRow: 1, endRow: 100 }),
        at("d.docx", {}),
      ],
    },
  });
  render(<WikiViewer {...props} />);
  for (const place of [
    "a.pdf · page 3",
    "b.pptx · slide 2",
    "c.xlsx · Costs, rows 1–100",
    "d.docx",
  ])
    expect(screen.getByText(place)).toBeTruthy();
});

it("offers no Save for an answer that found nothing", () => {
  const { props } = clientWith({
    labels,
    wikis,
    snapshots: [],
    answer: { ...answer, text: "Nothing matches.", citations: [], mode: "extractive" },
  });
  render(<WikiViewer {...props} />);
  expect(screen.getByText("Nothing matches.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
});

it("shows a cited section's text, and that it is searching", () => {
  const { props } = clientWith({
    labels,
    wikis,
    snapshots: [],
    answer,
    busy: true,
    source: { ...citation, text: "# Vector index\nThe whole section." },
  });
  render(<WikiViewer {...props} />);
  expect(screen.getByText("Searching the wikis…")).toBeTruthy();
  expect(screen.getByText(/The whole section\./)).toBeTruthy();
});

it("a section opens at the source that was pressed, and is in sight (#1110)", () => {
  const second = { ...citation, cite: "[[/other.md#b]]", title: "Other", section: "b" };
  const model: Record<string, unknown> = {
    labels,
    wikis,
    snapshots: [],
    answer: { ...answer, citations: [citation, second] },
  };
  const { props } = clientWith(model);
  const scrolled = vi.fn();
  Element.prototype.scrollIntoView = scrolled;
  const view = render(<WikiViewer {...props} />);
  const [first, other] = screen.getAllByRole("listitem") as [HTMLElement, HTMLElement];
  fireEvent.click(within(other).getByRole("button", { name: "Show" }));
  model.source = { ...second, text: "The other section." };
  view.rerender(<WikiViewer {...props} />);
  expect(within(other).getByText("The other section.")).toBeTruthy();
  expect(within(first).queryByText("The other section.")).toBeNull();
  expect(screen.getAllByText("The other section.")).toHaveLength(1);
  expect(scrolled).toHaveBeenCalledTimes(1);
  // pressed again, when it went out of sight meanwhile
  fireEvent.click(within(other).getByRole("button", { name: "Show" }));
  expect(scrolled).toHaveBeenCalledTimes(2);
});

it("lists the saved answers and reports; opens and deletes one; draws an open report", () => {
  const { props, run } = clientWith({
    labels,
    wikis,
    snapshots: [{ id: "a1", kind: "report", title: "Basics", at: 1, count: 2 }],
    snapshot: { id: "a1", kind: "report", title: "Basics", at: 1, answers: [answer, answer] },
  });
  render(<WikiViewer {...props} />);
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Saved" }));
  fireEvent.click(screen.getByRole("tab", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Basics" }));
  expect(run).toHaveBeenLastCalledWith(WIKI_VIEW, { name: "open-snapshot", context: { id: "a1" } });
  fireEvent.click(screen.getByRole("button", { name: "Delete Basics" }));
  expect(run).toHaveBeenLastCalledWith(WIKI_VIEW, {
    name: "delete-snapshot",
    context: { id: "a1" },
  });
  expect(screen.getAllByText("Where?")).toHaveLength(2);
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Answer" }));
});

it("its menus save the answer and index again; its outline goes to the sources and what is saved", async () => {
  const scrolled: (string | null)[] = [];
  Element.prototype.scrollIntoView = function () {
    scrolled.push(this.getAttribute("data-part"));
  };
  const snapshots = [{ id: "a1", kind: "report", title: "Basics", at: 1, count: 2 }];
  const { props, run } = clientWith({ labels, wikis, snapshots, answer });
  const { unmount } = render(<WikiViewer {...props} />);
  expect(told.tools.map((tool) => [tool.id, tool.menu, tool.enabled])).toEqual([
    ["save", "file", true],
    ["reindex", "edit", true],
  ]);
  told.tools[0]?.run?.();
  expect(run).toHaveBeenLastCalledWith(WIKI_VIEW, { name: "save", context: {} });
  const [first, saved] = told.outline?.entries ?? [];
  expect(first).toMatchObject({ id: "answer", label: answer.question });
  expect(first?.children?.[0]).toMatchObject({ id: "source-0" });
  expect(saved?.children).toEqual([{ id: "saved-a1", label: "Basics" }]);
  const go = (id: string) => act(async () => told.outline?.go(id));
  await go("saved-a1");
  expect(screen.getByRole("button", { name: "Basics" })).toBeTruthy();
  await waitFor(() => expect(scrolled).toEqual(["saved-a1"]));
  await go("source-0");
  await waitFor(() => expect(scrolled).toEqual(["saved-a1", "source-0"]));
  unmount();
  // who only reads has nothing to save
  render(<WikiViewer {...clientWith({ labels, wikis, answer, reader: true }).props} />);
  expect(told.tools).toEqual([]);
});

it("counts the documents not read, and lists them with why when asked, as the member", async () => {
  const guide = { ...wikis[0], unread: 3 };
  const other = { ...wikis[0], id: "notes/other", uri: "resource://notes/other", unread: 0 };
  const command = vi.fn(async (..._args: unknown[]) => ({
    indexes: [
      {
        project: "resource://notes",
        files: [
          { path: "guide/locked.pdf", reason: "protected" },
          { path: "guide/scan.pdf", reason: "scanned" },
        ],
        total: 3,
        partial: false,
      },
    ],
  }));
  start({ run: command } as never);
  const model = { labels, wikis: [guide, other], snapshots: [], answer: { ...answer, unread: 3 } };
  const { rerender } = render(<WikiViewer {...clientWith(model).props} />);
  expect(screen.getByText(/^Documents not read: 3\./)).toBeTruthy();
  // no name is asked for before the list is opened
  expect(command).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Files not read: 3" }));
  expect((await screen.findByText("notes/guide/scan.pdf")).parentElement?.textContent).toContain(
    "scanned?",
  );
  expect(screen.getByText("protected by a password")).toBeTruthy();
  expect(screen.getByText("and 1 more")).toBeTruthy();
  expect(command.mock.calls[0]?.[1]).toMatchObject({ folders: [guide.uri, other.uri] });
  // the wikis read again while it is open, the count the same: the list is asked for again
  command.mockResolvedValueOnce({
    indexes: [
      {
        project: "resource://notes",
        files: [{ path: "guide/new.pdf", reason: "scanned" }],
        total: 3,
        partial: false,
      },
    ],
  });
  const again = { ...model, wikis: [{ ...guide, indexed: 2 }, other] };
  rerender(<WikiViewer {...clientWith(again).props} />);
  expect(await screen.findByText("notes/guide/new.pdf")).toBeTruthy();
  expect(screen.queryByText("notes/guide/scan.pdf")).toBeNull();
});

it("says nothing of unread documents when all were read", () => {
  const { props } = clientWith({
    labels,
    wikis: [{ ...wikis[0], unread: 0 }],
    snapshots: [],
    answer,
  });
  render(<WikiViewer {...props} />);
  expect(screen.queryByText(/not read/)).toBeNull();
});

it("shows a member who only reads the answer and its sections, and no button that is not for them", () => {
  const { props, run } = clientWith({ labels, wikis, snapshots: [], answer, reader: true });
  render(<WikiViewer {...props} />);
  fireEvent.change(screen.getByPlaceholderText("Ask the wikis"), { target: { value: "Why?" } });
  fireEvent.click(screen.getByRole("button", { name: "Ask" }));
  expect(run).toHaveBeenLastCalledWith(WIKI_VIEW, {
    name: "ask",
    context: { question: "Why?", wiki: "" },
  });
  expect(screen.getAllByRole("button", { name: labels.show }).length).toBeGreaterThan(0);
  for (const name of [labels.open, labels.save, labels.reindex])
    expect(screen.queryByRole("button", { name })).toBeNull();
});

it("draws an answer given elsewhere: its text, its sources, the section a chip shows", () => {
  const { props, run } = clientWith({ labels, result: answer });
  render(<WikiAnswer {...props} />);
  expect(screen.queryByRole("textbox")).toBeNull();
  const [cited] = answer.citations;
  fireEvent.click(screen.getByRole("button", { name: `[1] ${cited?.title}` }));
  expect(run).toHaveBeenLastCalledWith(WIKI_VIEW, {
    name: "cite",
    context: { cite: cited?.cite },
  });
});

it("says of a model's answer that cites nothing that it has no source", () => {
  const bare = { ...answer, mode: "model", text: "Slate lasts.", citations: [] };
  const { props } = clientWith({ labels, result: bare });
  const { rerender } = render(<WikiAnswer {...props} />);
  expect(screen.getByRole("note").textContent).toBe("No source");
  // what was quoted, or that nothing was found, is told in the answer
  const { props: found } = clientWith({ labels, result: answer });
  rerender(<WikiAnswer {...found} />);
  expect(screen.queryByRole("note")).toBeNull();
});
