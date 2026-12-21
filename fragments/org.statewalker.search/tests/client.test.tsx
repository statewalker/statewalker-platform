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
  const type = fragment
    .contributes?.({} as never)
    .find((c) => c.kind === "viewType" && c.type === SEARCH_TYPE);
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
  const { props } = clientWith({ labels, results: [], busy: true, status: "Nothing to look for" });
  render(<SearchPanel {...props} />);
  expect(screen.getByText("Nothing matches.")).toBeTruthy();
  expect(screen.getByText("Searching…")).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toBe("Nothing to look for");
});
