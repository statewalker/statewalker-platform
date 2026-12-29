// @vitest-environment jsdom
// A file pane's own list (statewalker-platform#793): this page's folder comes back when its
// connection drops and when the page is loaded again, whatever another page of the member shows.

import type { ComponentProps } from "@statewalker/webrun-views-react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { FilePane } from "../client/files-components.js";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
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

/** A page's connection: `own` opens its list of a pane, a drop takes it. */
function connection() {
  const listeners = new Set<(id: string) => void>();
  const own = new Map<string, object>();
  const model = (folder: string) => ({
    folder,
    sort: { by: "name", desc: false },
    rows: [
      { uri: "resource://notes", name: "..", kind: "up", icon: "arrow-up" },
      ...["a.md", "b.md", "c.md"].map((name) => ({
        uri: `${folder}/${name}`,
        name,
        kind: "file",
        icon: "file",
      })),
    ],
    selection: [`${folder}/a.md`],
    crumbs: [],
    labels: {},
  });
  const labels = { copy: "Copy to {folder}", move: "Move to {folder}" };
  const changed = () => act(() => listeners.forEach((each) => void each("")));
  const run = vi.fn(async (_id: string, _action: { name: string; context: object }) => undefined);
  const client = {
    surfaceIds: () => ["pane-1", "pane-2", ...own.keys()],
    model: (id: string) => own.get(id) ?? { folder: "resource://notes", labels },
    onChange: (each: (id: string) => void) => {
      listeners.add(each);
      return () => listeners.delete(each);
    },
    run,
  };
  return {
    client,
    run,
    asked: (pane: string) =>
      run.mock.calls.filter(([id, a]) => id === pane && a.name === "own").map(([, a]) => a.context),
    show(pane: string, folder: string) {
      own.set(`${pane}@me`, model(folder));
      changed();
    },
    drop() {
      own.clear();
      run.mockClear();
      changed();
    },
  };
}

it("comes back to this page's own folders after a drop and after a reload", async () => {
  sessionStorage.clear();
  const page = connection();
  const props = { client: page.client, surfaceId: "pane-1", props: {}, node: {} };
  render(<FilePane {...(props as unknown as ComponentProps)} />);
  expect(page.asked("pane-1")).toEqual([{}]);
  page.show("pane-1", "resource://notes/docs");
  page.show("pane-2", "resource://notes/src");

  // the buttons copy to the folder of the opposite list
  fireEvent.click(screen.getByRole("button", { name: "Copy to src" }));
  expect(page.run).toHaveBeenCalledWith(
    "pane-1@me",
    expect.objectContaining({
      name: "run",
      context: expect.objectContaining({
        args: { from: ["resource://notes/docs/a.md"], to: "resource://notes/src" },
      }),
    }),
  );

  page.drop();
  const docs = expect.objectContaining({ folder: "resource://notes/docs" });
  const src = expect.objectContaining({ folder: "resource://notes/src" });
  expect(page.asked("pane-1")).toEqual([docs]);
  expect(page.asked("pane-2")).toEqual([src]);

  // loaded again: only the browser's storage is left
  cleanup();
  vi.resetModules();
  const again = await import("../client/files-components.js");
  const next = connection();
  render(<again.FilePane {...({ ...props, client: next.client } as unknown as ComponentProps)} />);
  expect(next.asked("pane-1")).toEqual([docs]);
  expect(next.asked("pane-2")).toEqual([src]);
  // the components are loaded a second time, which takes seconds on a busy machine
}, 30_000);

it("acts on the row just picked, before the runtime has answered", async () => {
  const page = connection();
  const props = { client: page.client, surfaceId: "pane-1", props: {}, node: {} };
  page.show("pane-2", "resource://notes/src");
  page.show("pane-1", "resource://notes/docs");
  render(<FilePane {...(props as unknown as ComponentProps)} />);
  const list = screen.getByRole("grid");
  const copied = () =>
    page.run.mock.calls
      .filter(([, a]) => a.name === "run")
      .map(([, a]) => (a.context as { args: { from: string[] } }).args.from);
  const picked = () => list.querySelector("[aria-selected=true]")?.textContent;
  expect(picked()).toContain("a.md");
  // the runtime's selection stays a.md: its answer is on the way
  fireEvent.keyDown(list, { key: "ArrowDown" });
  fireEvent.keyDown(list, { key: "ArrowDown" });
  expect(picked()).toContain("c.md");
  fireEvent.keyDown(list, { key: "ArrowUp" });
  fireEvent.keyDown(list, { key: "F5" });
  expect(copied()).toEqual([["resource://notes/docs/b.md"]]);
  // Enter on `..` goes up, though a file stays selected
  fireEvent.keyDown(list, { key: "Home" });
  fireEvent.keyDown(list, { key: "Enter" });
  await act(async () => {});
  expect(page.run).toHaveBeenCalledWith("pane-1@me", {
    name: "navigate",
    context: { uri: "resource://notes" },
  });
});
