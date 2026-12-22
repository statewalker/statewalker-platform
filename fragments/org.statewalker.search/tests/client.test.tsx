// @vitest-environment jsdom
// The search fragment's client half (statewalker/statewalker-root#862): SearchPanel draws the
// search view's data model with the shadcn kit: the query, the folder, and the blocks found.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { activate, SearchPanel } from "../client/client.js";
import { SEARCH_PANEL, SEARCH_TYPE, searchView } from "../src/api.js";
import fragment from "../src/index.js";

const VIEW = searchView("alice");

afterEach(() => {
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
  empty: "Type words",
  none: "Nothing matches.",
  lines: "lines {start}–{end}",
  open: "Open",
  reading: "What search reads",
  read: "Files read: {count}",
  notYet: "Not read yet",
  checked: "checked {when}",
  unread: "Files not read: {count}",
  more: "and {count} more",
  partial: "Too many files",
  kind: "not a text file",
  size: "larger than 2 MB",
  again: "Read again",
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
    context: { query: "embeddings", under: "resource://notes/guide" },
  });
});

it("draws the blocks found; one opens its document", () => {
  const { props, run } = clientWith({ labels, results: [hit], query: "vector" });
  render(<SearchPanel {...props} />);
  const item = screen.getByRole("listitem");
  expect(within(item).getByText("Vector index")).toBeTruthy();
  expect(within(item).getByText("guide/setup.md · lines 4–6")).toBeTruthy();
  expect(within(item).getByText(/persists embeddings/)).toBeTruthy();
  fireEvent.click(within(item).getByRole("button", { name: "Open guide/setup.md" }));
  expect(run).toHaveBeenLastCalledWith(VIEW, {
    name: "open",
    context: { uri: "resource://notes/guide/setup.md" },
  });
});

it("says when nothing matches, when it is searching, and why it failed", () => {
  const { props } = clientWith({
    labels,
    query: "zebra",
    results: [],
    busy: true,
    status: "Nothing to look for",
  });
  render(<SearchPanel {...props} />);
  expect(screen.getByText("Nothing matches.")).toBeTruthy();
  expect(screen.getByText("Searching…")).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toBe("Nothing to look for");
});

const reading = [
  {
    project: "resource://notes",
    documents: 3,
    indexed: 1,
    files: [
      { path: "photo.png", reason: "kind" },
      { path: "big.csv", reason: "size" },
    ],
    total: 5,
    partial: false,
  },
  { project: "resource://site", documents: 0, files: [], total: 0, partial: true },
];

it("with no words typed, asks for and draws what a search reads; a project is read again", () => {
  const { props, run } = clientWith({
    labels,
    results: null,
    reading,
    rereading: "resource://site",
  });
  render(<SearchPanel {...props} />);
  expect(run).toHaveBeenCalledWith(VIEW, { name: "look", context: {} });
  const part = within(screen.getByRole("region", { name: "What search reads" }));
  expect(part.getByText(/^Files read: 3 · checked /)).toBeTruthy();
  expect(part.getByText("Not read yet")).toBeTruthy();
  expect(part.getByText("Too many files")).toBeTruthy();
  expect(part.queryByText("photo.png")).toBeNull();
  fireEvent.click(part.getByRole("button", { name: "Files not read: 5" }));
  expect(part.getByText("photo.png").parentElement?.textContent).toContain("not a text file");
  expect(part.getByText("big.csv").parentElement?.textContent).toContain("larger than 2 MB");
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
  // words typed: the results' place
  fireEvent.change(screen.getByPlaceholderText("Search the projects"), { target: { value: "x" } });
  expect(screen.queryByRole("region", { name: "What search reads" })).toBeNull();
});
