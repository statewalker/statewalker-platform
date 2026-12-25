// @vitest-environment jsdom
// The tree of a site's topics in jsdom: its levels, its menus and its keys run the view's `edit`.

import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { activate, SiteSources, SiteTopics, treeOf } from "../client/client.js";
import { SOURCES, TOPICS, type TopicRow } from "../src/api.js";
import { TEXTS } from "../src/texts.js";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;
globalThis.CSS ??= { escape: (s: string) => s } as unknown as typeof CSS;
afterEach(() => {
  document.body.innerHTML = "";
});

const topics: TopicRow[] = [
  { at: "a.0", depth: 0, title: "Budget", description: "agreed", uri: "resource://n/s/b.md" },
  { at: "b.0", depth: 1, title: "Fees", description: "" },
  { at: "c.0", depth: 0, title: "Planning", description: "", state: "Planned", problem: "Line 9" },
];
function draw(model: object) {
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockReturnValue({ labels: TEXTS, ...model } as never);
  const run = vi.spyOn(client, "run").mockResolvedValue(undefined as never);
  const props = { client, surfaceId: "s", props: {}, node: {} } as unknown as ComponentProps;
  const { container, rerender } = render(<SiteTopics {...props} />);
  const item = (at: string) => container.querySelector(`[data-topic="${at}"]`) as HTMLElement;
  const redraw = (next: object) => {
    vi.mocked(client.model).mockReturnValue({ labels: TEXTS, ...next } as never);
    rerender(<SiteTopics {...props} props={{}} />);
  };
  return { run, item, redraw, said: () => run.mock.calls.map((c) => JSON.stringify(c)).join("\n") };
}

test("the rows make a tree, and the component is the one the view names", () => {
  expect(treeOf(topics).map((t) => [t.title, t.under.map((u) => u.title)])).toEqual([
    ["Budget", ["Fees"]],
    ["Planning", []],
  ]);
  const component = vi.fn();
  activate({ component } as never);
  expect(component).toHaveBeenCalledWith(TOPICS, SiteTopics);
  expect(component).toHaveBeenCalledWith(SOURCES, SiteSources);
});

test("keys change the topic they are pressed on", () => {
  const { item, run, said } = draw({ topics, acts: [{}] });
  expect(screen.getByRole("tree", { name: "Topics" })).toBeTruthy();
  expect(screen.getByText("Line 9")).toBeTruthy();
  fireEvent.keyDown(item("b.0"), { key: "ArrowRight", altKey: true });
  fireEvent.keyDown(item("c.0"), { key: "F2" });
  fireEvent.keyDown(item("a.0"), { key: "Delete" });
  expect(run).toHaveBeenCalledTimes(3);
  expect(said()).toMatch(/"do":"move","at":"b.0","to":"in"/);
  expect(said()).toMatch(/"do":"title","at":"c.0"/);
  expect(said()).toMatch(/"do":"remove","at":"a.0"/);
});

test("without the right to change it, no menu and no key does anything", () => {
  const { item, run } = draw({ topics, acts: [] });
  expect(screen.queryByRole("button", { name: /Actions on/ })).toBeNull();
  fireEvent.keyDown(item("a.0"), { key: "Delete" });
  expect(run).not.toHaveBeenCalled();
});

test("an empty contents says what to do", () => {
  draw({ topics: [], acts: [{}] });
  expect(screen.getByText(/^No topic yet/)).toBeTruthy();
});

test("a topic moved by a key keeps the focus, also under a topic that had none", () => {
  const { item, redraw } = draw({ topics, acts: [{}] });
  item("c.0").focus();
  fireEvent.keyDown(item("c.0"), { key: "ArrowRight", altKey: true });
  // drawn again before the move is done: it is still waited for
  redraw({ topics: [...topics], acts: [{}] });
  const flat = topics.map((t) => ({ ...t, depth: 0 }));
  redraw({ topics: flat.map((t) => (t.at === "c.0" ? { ...t, depth: 1 } : t)), acts: [{}] });
  expect(item("c.0").getAttribute("aria-level")).toBe("2");
  expect(document.activeElement).toBe(item("c.0"));
});

test("the masks are drawn as they are written", () => {
  const client = new ClientStub("test");
  const sources = [{ source: "!**/drafts/**", files: "Files left out: 2" }];
  vi.spyOn(client, "model").mockReturnValue({ sources } as never);
  render(
    <SiteSources
      {...({ client, surfaceId: "s", props: {}, node: {} } as unknown as ComponentProps)}
    />,
  );
  expect(screen.getByText("!**/drafts/**")).toBeTruthy();
});
