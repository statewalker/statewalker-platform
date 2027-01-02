// @vitest-environment jsdom
// The search fragment's client half (statewalker/statewalker-root#862): SearchPanel draws the
// search view's data model with the shadcn kit: the query, the folder, and the blocks found.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { activate, SearchHits, SearchLines, SearchPanel, start } from "../client/client.js";
import { marked, wholes } from "../client/lines.js";
import { readyPatterns } from "../client/shared.js";
import {
  INDEXES_PANEL,
  SEARCH_HITS,
  SEARCH_LINES,
  SEARCH_PANEL,
  SEARCH_TYPE,
  Status,
  searchView,
  Unread,
} from "../src/api.js";
import fragment from "../src/index.js";
import { refusedPattern } from "../src/patterns.js";

let VIEW = searchView("alice");

const opened = vi.hoisted(() => vi.fn());
vi.mock("@statewalker/core.shell.browser", async (original) => ({
  ...(await original<typeof import("@statewalker/core.shell.browser")>()),
  openFile: opened,
}));

/** Each search has its own. */
const turn = expect.any(String);

let member = 0;
afterEach(() => {
  // what a view keeps is its member's: the next test is of another
  VIEW = searchView(`alice${++member}`);
  document.body.innerHTML = "";
});

function clientWith(model: object) {
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockImplementation(((s: string) =>
    s === VIEW ? model : undefined) as never);
  const run = vi.spyOn(client, "run").mockResolvedValue(undefined as never);
  const props = { client, surfaceId: VIEW, props: {}, node: {} } as unknown as ComponentProps;
  return { props, run };
}

const labels = {
  query: "Search the projects",
  under: "Under a folder",
  search: "Search",
  searching: "Searching…",
  back: "Back to “{query}”",
  empty: "Type words",
  none: "Nothing matches.",
  lines: "lines {start}–{end}",
  page: "page {page}",
  slide: "slide {slide}",
  rows: "{sheet}, rows {start}–{end}",
  open: "Open",
  reading: "What search reads",
  read: "Files read: {count}",
  notYet: "Not read yet",
  checked: "checked {when}",
  unread: "Files not read: {count}",
  more: "and {count} more",
  partial: "Too many files",
  kind: "holds no text",
  size: "too large",
  again: "Read again",
  meaning: "found by meaning: {count} of {total}",
  byWords: "Words",
  byMeaning: "Meaning",
  byParts: "Parts",
  pattern: "Pattern",
  matchCase: "Match case",
  patternQuery: "A regular expression",
  patternHint: "Lines are matched one by one",
  line: "line {line}",
  mayBeMore: "There may be more",
};
const hit = {
  uri: "resource://notes/guide/setup.md",
  project: "resource://notes",
  path: "guide/setup.md",
  key: "vector-index",
  title: "Vector index",
  startLine: 4,
  endLine: 6,
  score: 1,
  snippet: "The vector index persists embeddings to disk.",
};

it("is the client half the fragment declares; registers SearchPanel, the view type its tab", () => {
  expect(fragment.client?.source).toBe("../client/client.tsx");
  expect(existsSync(join(import.meta.dirname, "../src", fragment.client?.source ?? ""))).toBe(true);
  const component = vi.fn();
  const surface = vi.fn();
  activate({ define: vi.fn(), component, surface } as never);
  expect(component).toHaveBeenCalledWith(SEARCH_PANEL, SearchPanel);
  expect(component).toHaveBeenCalledWith(SEARCH_HITS, SearchHits);
  expect(component).toHaveBeenCalledWith(SEARCH_LINES, SearchLines);
  expect(fragment.client?.components).toEqual([
    SEARCH_PANEL,
    SEARCH_HITS,
    SEARCH_LINES,
    INDEXES_PANEL,
  ]);
  expect(surface).not.toHaveBeenCalled();
  const type = fragment.contributes?.find((c) => c.kind === "viewType" && c.type === SEARCH_TYPE);
  expect(type).toMatchObject({ title: "Search", icon: "search" });
});

it("searches the words typed, under the folder typed", () => {
  const { props, run } = clientWith({ labels, results: null });
  render(<SearchPanel {...props} />);
  expect(screen.getByText("Type words")).toBeTruthy();
  fireEvent.change(screen.getByPlaceholderText("Search the projects"), {
    target: { value: "embeddings" },
  });
  fireEvent.change(screen.getByPlaceholderText("Under a folder"), {
    target: { value: "resource://notes/guide" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  expect(run).toHaveBeenLastCalledWith(VIEW, {
    name: "search",
    context: { query: "embeddings", under: "resource://notes/guide", turn },
  });
});

it("draws the blocks found; one opens its document, at its place", () => {
  const { props } = clientWith({ labels, results: [hit], query: "vector" });
  render(<SearchPanel {...props} />);
  const item = screen.getByRole("listitem");
  // (the words searched are marked in it)
  expect(item.textContent).toContain("Vector index");
  expect(within(item).getByText("guide/setup.md · lines 4–6")).toBeTruthy();
  expect(within(item).getByText(/persists embeddings/)).toBeTruthy();
  fireEvent.click(within(item).getByRole("button", { name: "Open guide/setup.md: Vector index" }));
  expect(opened).toHaveBeenLastCalledWith("resource://notes/guide/setup.md", {
    place: expect.objectContaining({
      section: "vector-index",
      startLine: 4,
      // the document marks what is marked here
      found: { pattern: expect.stringContaining("vector"), flags: "iu", near: hit.snippet },
    }),
    newTab: false,
  });
  fireEvent.click(within(item).getByRole("button", { name: /^Open/ }), { ctrlKey: true });
  expect(opened.mock.lastCall?.[1]).toMatchObject({ newTab: true });
});

it("lists what was found that is no file before the files' parts; one opens by its own command", () => {
  const things = [
    {
      title: "Trip",
      kind: "Chat",
      detail: "the vector of",
      command: "chat/open",
      args: { id: "s1" },
    },
  ];
  const all = { ...labels, things: "Chats, todos and more", inFiles: "In the files" };
  const { props, run } = clientWith({ labels: all, results: [hit], things, query: "vector" });
  render(<SearchPanel {...props} />);
  expect(screen.getByText("In the files")).toBeTruthy();
  expect(screen.getByText("Chat · the vector of")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Open Chat: Trip" }));
  expect(run).toHaveBeenLastCalledWith("workbench", {
    name: "run",
    context: expect.objectContaining({ command: "chat/open", args: { id: "s1" } }),
  });
});

it("says where each is in its file: a page, a slide, the rows of a sheet", () => {
  const { startLine: _s, endLine: _e, ...other } = hit;
  const { props } = clientWith({
    labels,
    query: "vector",
    results: [
      { ...other, path: "a.pdf", key: "page-3", page: 3 },
      { ...other, path: "b.pptx", key: "slide-2", slide: 2 },
      { ...other, path: "c.xlsx", key: "s", sheet: "Costs", startRow: 1, endRow: 40 },
      { ...other, path: "d.docx", key: "intro" },
    ],
  });
  render(<SearchPanel {...props} />);
  for (const text of ["a.pdf · page 3", "b.pptx · slide 2", "c.xlsx · Costs, rows 1–40", "d.docx"])
    expect(screen.getByText(text)).toBeTruthy();
});

it("says what found each block, where there are several ways to find", () => {
  const { props } = clientWith({
    labels,
    query: "store",
    results: [
      { ...hit, by: ["words", "meaning"] },
      { ...hit, key: "b", by: ["meaning"] },
      { ...hit, key: "c", by: ["parts"] },
    ],
  });
  render(<SearchPanel {...props} />);
  expect(screen.getByText("guide/setup.md · lines 4–6 · Words + Meaning")).toBeTruthy();
  expect(screen.getByText("guide/setup.md · lines 4–6 · Meaning")).toBeTruthy();
  expect(screen.getByText("guide/setup.md · lines 4–6 · Parts")).toBeTruthy();
});

it("shows how far search by meaning is prepared, until it is", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    let meaning = 1;
    start({
      run: async (id: string) =>
        id === Status.id
          ? {
              indexes: [
                { project: "resource://notes", documents: 3, blocks: 9, indexed: 1, meaning },
              ],
            }
          : { indexes: [] },
    } as never);
    const { props } = clientWith({ labels, results: null });
    render(<SearchPanel {...props} />);
    expect(await screen.findByText(/found by meaning: 1 of 3/)).toBeTruthy();
    meaning = 3;
    await vi.advanceTimersByTimeAsync(2500);
    await waitFor(() => expect(screen.queryByText(/found by meaning/)).toBeNull());
    expect(screen.getByText(/Files read: 3/)).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});

const line = {
  uri: hit.uri,
  project: hit.project,
  path: hit.path,
  key: "vector-index",
  title: "Vector index",
  startLine: 4,
  endLine: 60,
  line: 9,
  text: "  a TODO, and a todo",
};

it("searches by a pattern once turned to it, with the case when asked", () => {
  const { props, run } = clientWith({ labels, results: null, lines: null });
  render(<SearchPanel {...props} />);
  expect(screen.queryByRole("button", { name: "Match case" })).toBeNull();
  // nothing typed yet: nothing to search
  fireEvent.click(screen.getByRole("button", { name: "Pattern" }));
  expect(run).not.toHaveBeenCalled();
  expect(screen.getByText("Lines are matched one by one")).toBeTruthy();
  fireEvent.change(screen.getByPlaceholderText("A regular expression"), {
    target: { value: "TO+DO " },
  });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  const context = { query: "TO+DO ", under: "", byPattern: true, matchCase: false, turn };
  expect(run).toHaveBeenLastCalledWith(VIEW, { name: "search", context });
  // with a pattern typed, a choice searches again at once
  fireEvent.click(screen.getByRole("button", { name: "Match case" }));
  expect(run).toHaveBeenLastCalledWith(VIEW, {
    name: "search",
    context: { ...context, matchCase: true },
  });
  fireEvent.click(screen.getByRole("button", { name: "Pattern" }));
  expect(run).toHaveBeenLastCalledWith(VIEW, {
    name: "search",
    context: { query: "TO+DO ", under: "", turn },
  });
});

it("draws the lines found by file, what matches marked; one opens its file at the line", () => {
  const { line: _l, startLine: _s, endLine: _e, ...other } = line;
  const { props } = clientWith({
    labels,
    query: "TODO|FIXME",
    byPattern: true,
    matchCase: false,
    partial: true,
    results: null,
    lines: [
      line,
      { ...line, line: 12, text: "FIXME" },
      { ...other, uri: "resource://notes/b.pdf", path: "b.pdf", page: 3, text: "TODO" },
    ],
  });
  const { container } = render(<SearchPanel {...props} />);
  expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
    "guide/setup.md",
    "b.pdf",
  ]);
  expect([...container.querySelectorAll("mark")].map((m) => m.textContent)).toEqual([
    "TODO",
    "todo",
    "FIXME",
    "TODO",
  ]);
  expect(screen.getByText("There may be more")).toBeTruthy();
  expect(screen.getByText("page 3")).toBeTruthy();
  fireEvent.click(
    screen.getByRole("button", { name: "Open guide/setup.md, line 9: a TODO, and a todo" }),
  );
  expect(opened).toHaveBeenLastCalledWith("resource://notes/guide/setup.md", {
    place: expect.objectContaining({
      section: "vector-index",
      startLine: 9,
      endLine: 9,
      found: { pattern: "TODO|FIXME", flags: "i", near: expect.stringContaining("a TODO") },
    }),
    newTab: false,
  });
  fireEvent.click(screen.getByRole("button", { name: /^Open b.pdf/ }), { ctrlKey: true });
  expect(opened.mock.lastCall).toMatchObject([
    "resource://notes/b.pdf",
    { place: { page: 3 }, newTab: true },
  ]);
});

it("says when no line matches", () => {
  const model = { labels, query: "x", byPattern: true, results: null, lines: [] };
  const { props } = clientWith(model);
  render(<SearchPanel {...props} />);
  expect(screen.getByText("Nothing matches.")).toBeTruthy();
});

it("shows the lines a call answered, marked by the pattern it was given", () => {
  const { props } = clientWith({
    labels,
    args: { pattern: "TODO" },
    result: { lines: [line], partial: false },
  });
  const { container } = render(<SearchLines {...props} />);
  expect([...container.querySelectorAll("mark")].map((m) => m.textContent)).toEqual(["TODO"]);
});

it("says when nothing matches, when it is searching, and why it failed", () => {
  const draw = (model: object) => {
    document.body.innerHTML = "";
    render(<SearchPanel {...clientWith({ labels, query: "zebra", ...model }).props} />);
  };
  draw({ results: [] });
  expect(screen.getByText(/Nothing matches\./)).toBeTruthy();
  draw({ results: null, busy: true });
  expect(screen.getByText("Searching…")).toBeTruthy();
  expect(screen.queryByText(/Nothing matches\./)).toBeNull();
  draw({ results: null, status: "Nothing to look for" });
  expect(screen.getByRole("alert").textContent).toBe("Nothing to look for");
  expect(screen.queryByText("Searching…")).toBeNull();
});

/** A panel whose model and whose runtime's answers the test gives. */
function panelWith(first: object) {
  let model: object = { labels, ...first };
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockImplementation(() => model as never);
  const ends: (() => void)[] = [];
  const run = vi
    .spyOn(client, "run")
    .mockImplementation(() => new Promise((end) => ends.push(() => end(undefined as never))));
  const props = { client, surfaceId: VIEW, props: {}, node: {} } as unknown as ComponentProps;
  const { rerender } = render(<SearchPanel {...props} />);
  const words = () => screen.getByPlaceholderText("Search the projects") as HTMLInputElement;
  return {
    run,
    words,
    type: (value: string) => fireEvent.change(words(), { target: { value } }),
    /** The turn of the last search asked. */
    turn: () => String(run.mock.lastCall?.[1]?.context?.turn),
    become(next: object) {
      model = { ...model, ...next };
      rerender(<SearchPanel {...props} props={{}} />);
    },
    end: (at: number) => act(async () => ends[at]?.()),
  };
}

it("empties the list as another search is typed; Escape brings the one before back", () => {
  const { type, words, run } = panelWith({ query: "vector", results: [hit] });
  expect(screen.getByText("guide/setup.md · lines 4–6")).toBeTruthy();
  type("vectors");
  expect(screen.queryByRole("listitem")).toBeNull();
  expect(screen.queryByText("Nothing matches.")).toBeNull();
  fireEvent.keyDown(words(), { key: "Escape" });
  expect(words().value).toBe("vector");
  expect(screen.getByRole("listitem")).toBeTruthy();
  // without keys, a button does it; with no words typed too
  type("");
  expect(screen.queryByRole("listitem")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Back to “vector”/ }));
  expect(words().value).toBe("vector");
  expect(screen.getByRole("listitem")).toBeTruthy();
  expect(run).not.toHaveBeenCalled();
});

it("shows that it searches from the press on, until the answer is there", async () => {
  const { type, words, run, turn, become, end } = panelWith({ query: "vector", results: [hit] });
  type("disk");
  expect(screen.queryByText("Searching…")).toBeNull();
  fireEvent.submit(words().closest("form") as HTMLFormElement);
  // the runtime has said nothing yet
  expect(screen.getByText("Searching…")).toBeTruthy();
  expect(screen.queryByRole("listitem")).toBeNull();
  // pressed again: it runs already
  fireEvent.submit(words().closest("form") as HTMLFormElement);
  expect(run).toHaveBeenCalledTimes(1);
  become({ query: "disk", turn: turn(), busy: true, results: null });
  expect(screen.getByText("Searching…")).toBeTruthy();
  become({ busy: false, results: [{ ...hit, title: "Disk" }] });
  await end(0);
  expect(screen.queryByText("Searching…")).toBeNull();
  expect(screen.getByRole("listitem").textContent).toContain("Disk");
});

it("keeps what is typed while a search runs, and shows its answer once asked back", async () => {
  const { type, words, turn, become } = panelWith({ results: null });
  type("disk");
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  type("disk space");
  become({ query: "disk", turn: turn(), busy: false, results: [hit] });
  expect(words().value).toBe("disk space");
  expect(screen.queryByRole("listitem")).toBeNull();
  fireEvent.keyDown(words(), { key: "Escape" });
  expect(words().value).toBe("disk");
  expect(screen.getByRole("listitem")).toBeTruthy();
});

it("stops saying that it searches when the search could not be asked", async () => {
  const { type, end } = panelWith({ results: null });
  type("disk");
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  expect(screen.getByText("Searching…")).toBeTruthy();
  await end(0);
  expect(screen.queryByText("Searching…")).toBeNull();
});

it("follows a search that the member asked for on another page", () => {
  const { words, type, become } = panelWith({ query: "vector", results: [hit], turn: "a" });
  type("vect");
  become({ query: "disk", turn: "b", results: [{ ...hit, title: "Disk" }] });
  expect(words().value).toBe("disk");
  expect(screen.getByRole("listitem").textContent).toContain("Disk");
  // in a folder: told once the answer is there
  become({ query: "plan", turn: "c", busy: true, results: null });
  become({ under: "/notes/web", busy: false, results: [hit] });
  expect((screen.getByPlaceholderText("Under a folder") as HTMLInputElement).value).toBe(
    "/notes/web",
  );
  expect(screen.getByRole("listitem")).toBeTruthy();
});

it("keeps what is typed when the runtime starts again, with no search yet", () => {
  const { words, type, become } = panelWith({ query: "vector", results: [hit], turn: "a" });
  type("a long search not asked yet");
  become({ query: "", turn: "", results: null });
  expect(words().value).toBe("a long search not asked yet");
});

/** What the runtime answers the page's member. */
const answers: Record<string, unknown> = {
  [Status.id]: {
    indexes: [
      { project: "resource://notes", documents: 3, blocks: 9, indexed: 1 },
      { project: "resource://site", documents: 0, blocks: 0 },
    ],
  },
  [Unread.id]: {
    indexes: [
      {
        project: "resource://notes",
        files: [
          { path: "photo.png", reason: "kind" },
          { path: "big.csv", reason: "size" },
        ],
        total: 5,
        partial: false,
      },
      { project: "resource://site", files: [], total: 0, partial: true },
    ],
  },
};

it("with no words typed, asks for and draws what a search reads; a project is read again", async () => {
  const ask = vi.fn(async (id: string) => answers[id]);
  start({ run: ask } as never);
  const model = { labels, results: null, rereading: "resource://site", reread: 0 };
  const { props, run } = clientWith(model);
  const { rerender } = render(<SearchPanel {...props} />);
  const part = within(await screen.findByRole("region", { name: "What search reads" }));
  expect(part.getByText(/^Files read: 3 · checked /)).toBeTruthy();
  expect(part.getByText("Not read yet")).toBeTruthy();
  expect(part.getByText("Too many files")).toBeTruthy();
  expect(part.queryByText("photo.png")).toBeNull();
  fireEvent.click(part.getByRole("button", { name: "Files not read: 5" }));
  expect(part.getByText("photo.png").parentElement?.textContent).toContain("holds no text");
  expect(part.getByText("big.csv").parentElement?.textContent).toContain("too large");
  expect(part.getByText("and 3 more")).toBeTruthy();
  const again = part.getByRole("button", { name: "Read again notes" }) as HTMLButtonElement;
  fireEvent.click(again);
  expect(run).toHaveBeenLastCalledWith(VIEW, {
    name: "read",
    context: { project: "resource://notes" },
  });
  expect(again.disabled).toBe(false);
  const site = part.getByRole("button", { name: "Read again site" }) as HTMLButtonElement;
  expect(site.disabled).toBe(true);
  // read again: asked for anew
  expect(ask).toHaveBeenCalledTimes(2);
  model.reread = 1;
  rerender(<SearchPanel {...props} />);
  await waitFor(() => expect(ask).toHaveBeenCalledTimes(4));
  // words typed: the results' place
  fireEvent.change(screen.getByPlaceholderText("Search the projects"), { target: { value: "x" } });
  expect(screen.queryByRole("region", { name: "What search reads" })).toBeNull();
});

it("says why what a search reads cannot be listed", async () => {
  start({ run: vi.fn().mockRejectedValue(new Error("No connection")) } as never);
  const { props } = clientWith({ labels, results: null });
  render(<SearchPanel {...props} />);
  expect((await screen.findByRole("alert")).textContent).toBe("No connection");
});

it("gives a member who only reads no button to read a project again", async () => {
  start({ run: vi.fn(async (id: string) => answers[id]) } as never);
  const { props } = clientWith({ labels, results: null, rereading: "", reread: 0, reader: true });
  render(<SearchPanel {...props} />);
  expect(await screen.findByText("notes")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Read again/ })).toBeNull();
});

it("draws what a search answered elsewhere: the blocks alone, or that there is none", () => {
  const { props } = clientWith({ labels, result: { results: [hit] } });
  render(<SearchHits {...props} />);
  expect(screen.queryByRole("textbox")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Open guide/setup.md: Vector index" }));
  expect(opened.mock.lastCall?.[0]).toBe(hit.uri);
  document.body.innerHTML = "";
  render(<SearchHits {...clientWith({ labels, result: { results: [] } }).props} />);
  expect(screen.getByText("Nothing matches.")).toBeTruthy();
});

it("searches the project worked in alone, or everywhere again", () => {
  const texts = { ...labels, onlyIn: "Only in {project}" };
  const { props, run } = clientWith({ labels: texts, query: "plan", current: "/notes/web" });
  render(<SearchPanel {...props} />);
  fireEvent.click(screen.getByText("Only in web"));
  expect(run).toHaveBeenLastCalledWith(VIEW, {
    name: "search",
    context: { query: "plan", under: "/notes/web", turn },
  });
  expect((screen.getByLabelText("Under a folder") as HTMLInputElement).value).toBe("/notes/web");
  fireEvent.click(screen.getByText("Only in web"));
  expect(run).toHaveBeenLastCalledWith(VIEW, {
    name: "search",
    context: { query: "plan", under: "", turn },
  });
});

it("says that one folder alone was searched when nothing is found, and searches everywhere", () => {
  const texts = { ...labels, noneUnder: "Only {folder} was searched.", everywhere: "Everywhere" };
  const model = { labels: texts, query: "plan", under: "/notes/web", results: [] };
  const { props, run } = clientWith(model);
  render(<SearchPanel {...props} />);
  expect(screen.getByText("Only /notes/web was searched.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Everywhere" }));
  expect(run).toHaveBeenLastCalledWith(VIEW, {
    name: "search",
    context: { query: "plan", under: "", turn },
  });
});

it("marks the words searched, and says what to try when nothing is found", () => {
  const hit = {
    project: "resource://notes",
    path: "a.md",
    uri: "resource://notes/a.md",
    key: "",
    title: "Windows",
    snippet: "Two windows of the loft",
    by: ["words"],
  };
  const { props } = clientWith({ query: "the window", results: [hit], labels });
  const { container } = render(<SearchPanel {...props} />);
  expect([...container.querySelectorAll("mark")].map((m) => m.textContent)).toEqual([
    "Windows",
    "windows",
  ]);
  document.body.innerHTML = "";
  const none = clientWith({
    query: "xyzzyq",
    results: [],
    labels: { ...labels, noneHint: "Try fewer words." },
  });
  render(<SearchPanel {...none.props} />);
  expect(screen.getByText("Nothing matches. Try fewer words.")).toBeTruthy();
});

it("marks the whole date or amount that a pattern ready to use finds (platform#1108)", () => {
  const of = (id: "date" | "amount" | "email", text: string) => {
    const { container, unmount } = render(
      <p>{marked(text, new RegExp(readyPatterns("en")[id], "gi"), true)}</p>,
    );
    const marks = [...container.querySelectorAll("mark")].map((m) => m.textContent);
    unmount();
    return marks;
  };
  expect(of("date", "On 14 March, then 2027-02-03.")).toEqual(["14 March", "2027-02-03"]);
  expect(of("amount", "4 | 3 200 € | 12 600 €")).toEqual(["3 200 €", "12 600 €"]);
  expect(of("email", "Ask bob.m@example.org, or")).toEqual(["bob.m@example.org"]);
});

it("hands the whole of what a ready pattern finds to the document that it opens", () => {
  const text = "3 200 € on 14 March 2026, 4.50 € (today)";
  const whole = wholes(text, new RegExp(readyPatterns("en").amount, "giu"));
  expect([...text.matchAll(whole as RegExp)].map(([m]) => m.trim())).toContain("3 200 €");
  expect(() => wholes("a+b (c)", /b/giu)).not.toThrow();
});

it("offers patterns ready to use, which the search takes", () => {
  for (const language of ["en", "de", "fr", "ru"])
    for (const pattern of Object.values(readyPatterns(language)))
      expect(refusedPattern(pattern), `${language} ${pattern}`).toBeUndefined();
  const finds = (id: "date" | "amount" | "email", text: string, language = "en") =>
    new RegExp(readyPatterns(language)[id], "i").test(text);
  expect(finds("date", "on 14 March")).toBe(true);
  expect(finds("date", "2026-03-14")).toBe(true);
  expect(finds("date", "am 14. März", "de")).toBe(true);
  expect(finds("date", "14 rooms")).toBe(false);
  // in whatever language the page is (platform#1108)
  for (const date of ["14 March", "5 May", "30 April", "14. März", "1. Mai", "3 août", "2 Dez."])
    for (const language of ["en", "de", "fr", "ru"])
      expect(finds("date", date, language)).toBe(true);
  expect(finds("amount", "costs 1,200 €")).toBe(true);
  expect(finds("email", "ask bob.m@example.org")).toBe(true);
  const { props, run } = clientWith({
    byPattern: true,
    labels: { ...labels, "ready.email": "An e-mail address" },
  });
  render(<SearchPanel {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "An e-mail address" }));
  expect(run).toHaveBeenCalledWith(
    VIEW,
    expect.objectContaining({
      name: "search",
      context: expect.objectContaining({ query: readyPatterns().email, byPattern: true }),
    }),
  );
});

it("shows the words of a Word or PDF file without the signs of Markdown", () => {
  const snippet = "## 1. Technical data\n\n| Stove | **600 €** |\n| --- | --- |\n600 € |";
  const results = [{ ...hit, path: "papers/offer.docx", uri: "resource://n/offer.docx", snippet }];
  render(<SearchHits {...clientWith({ labels, result: { results } }).props} />);
  const shown = screen.getByRole("button").textContent ?? "";
  expect(shown).toContain("1. Technical data\nStove · 600 €\n600 €");
  expect(shown).not.toMatch(/[#*|]/);
});
