// @vitest-environment jsdom
// The client half in jsdom, the engines replaced by stand-ins (they draw with WebAssembly and
// layout, which jsdom lacks): it registers the three viewers, each reads its file through the page's
// content route, and says so when it cannot be read; a new revision is read again.

import type {
  DocumentOutline,
  EditorTool,
  GoToPlace,
  ToolValue,
} from "@statewalker/core.sdk/client";
import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { type ComponentType, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { afterEach, expect, test, vi } from "vitest";
import { activate, start } from "../client/client.js";
import { OfferedActions, useViewTools } from "../client/frame.js";
import { type Nodes, sectionEnd, sectionStart } from "../client/headings.js";
import { SHEET_VIEWER, SLIDES_VIEWER } from "../src/api.js";
import fragment from "../src/index.js";
import { LABELS, type LabelKey } from "../src/labels.js";

const opened = vi.hoisted(() => ({ files: [] as { name: string; size: number }[] }));
const book = vi.hoisted(() => {
  const drawn = new Set<() => void>();
  const made = {
    tabs: [{ name: "Costs" }, { name: "Paid" }],
    active: 0,
    subscribe: (draw: () => void) => {
      drawn.add(draw);
      return () => void drawn.delete(draw);
    },
    show: (tab: number) => {
      made.active = tab;
      for (const draw of drawn) draw();
    },
    highlightRanges: vi.fn(),
    clearHighlightedRanges: vi.fn(),
  };
  return made;
});
const deck = vi.hoisted(() => ({
  goToSlide: vi.fn(),
  // biome-ignore lint/suspicious/noExplicitAny: what the viewer gives the engine
  props: {} as Record<string, ((value?: any) => void) | undefined>,
}));
vi.mock("@extend-ai/react-pptx", () => ({
  usePptxViewer: () => ({ controller: deck, ref: () => {} }),
  usePptxViewerThumbnails: () => ({ thumbnails: [] }),
  ReactPptxViewer: (props: typeof deck.props) => {
    deck.props = props;
    return <div>slides</div>;
  },
}));
/** What the viewer told the page: how to go to a place, its tools and its outline. */
const told = vi.hoisted(() => ({
  goTo: undefined as GoToPlace | undefined,
  tools: [] as readonly EditorTool[],
  outline: undefined as DocumentOutline | undefined,
}));
const entry = (id: string) => told.tools.find((tool) => tool.id === id);
vi.mock("@statewalker/core.shell.browser", async (original) => ({
  ...(await original<typeof import("@statewalker/core.shell.browser")>()),
  useDocument: (_id: string, { goTo, tools = [], outline }: Partial<typeof told>) => {
    Object.assign(told, { goTo, tools, outline });
  },
}));
vi.mock("@extend-ai/react-xlsx", () => ({
  XlsxViewerProvider: (p: { file: ArrayBuffer; fileName: string; children: unknown }) => {
    opened.files.push({ name: p.fileName, size: p.file.byteLength });
    return p.children;
  },
  XlsxViewer: () => (
    <>
      <button type="button">grid</button>
      {createPortal(
        <div role="menu" aria-label="Cells">
          <button type="button" role="menuitem">
            Copy cell
          </button>
        </div>,
        document.body,
      )}
    </>
  ),
  useXlsxViewer: () => ({
    tabs: book.tabs,
    activeTabIndex: useSyncExternalStore(book.subscribe, () => book.active),
    setActiveTabIndex: book.show,
    highlightRanges: book.highlightRanges,
    clearHighlightedRanges: book.clearHighlightedRanges,
  }),
  useXlsxViewerZoom: () => ({ zoomScale: 100, setZoomScale() {} }),
}));

afterEach(() => {
  cleanup();
  opened.files.length = 0;
});

const viewers = () => {
  const found = new Map<string, ComponentType<ComponentProps>>();
  activate({ component: (name: string, c: never) => found.set(name, c) } as never);
  return found;
};
function propsFor(model: object): ComponentProps {
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockImplementation((() => model) as never);
  return { client, surfaceId: "viewer", props: {}, node: {} } as unknown as ComponentProps;
}
const t = (key: LabelKey) => LABELS[key];

test("the client half registers the components the fragment declares", () => {
  expect([...viewers().keys()]).toEqual(fragment.client?.components);
});

test("a workbook is read through the content route, and again at a new revision", async () => {
  const read = vi.fn(async () => new Uint8Array(5));
  start({ content: { read, write: vi.fn() } } as never);
  const Viewer = viewers().get(SHEET_VIEWER) as ComponentType<ComponentProps>;
  const model = { uri: "resource://notes/a/budget.xlsx", title: "a/budget.xlsx", rev: "1" };
  const view = render(<Viewer {...propsFor(model)} />);
  await screen.findByText("grid");
  expect(read).toHaveBeenCalledWith(model.uri);
  expect(opened.files.at(-1)).toEqual({ name: "budget.xlsx", size: 5 });
  read.mockResolvedValue(new Uint8Array(9));
  view.rerender(<Viewer {...propsFor({ ...model, rev: "2" })} />);
  await waitFor(() => expect(opened.files.at(-1)?.size).toBe(9));
});

test("whoever types in a table is told that it only shows the file, and how to write it", async () => {
  const run = vi.fn(async (_id: string, _args?: object) => ({ actions: [] }));
  const read = vi.fn(async () => new TextEncoder().encode("a,b\n1,2\n"));
  start({ run, content: { read, write: vi.fn() } } as never);
  const Viewer = viewers().get(SHEET_VIEWER) as ComponentType<ComponentProps>;
  const uri = "resource://notes/a/t.csv";
  render(<Viewer {...propsFor({ uri, title: "a/t.csv", rev: "1" })} />);
  const grid = await screen.findByText("grid");
  fireEvent.keyDown(grid, { key: "ArrowDown" });
  fireEvent.keyDown(grid, { key: "c", ctrlKey: true });
  expect(screen.queryByText(LABELS["sheet.readOnly"])).toBeNull();
  fireEvent.keyDown(grid, { key: "3" });
  screen.getByText(LABELS["sheet.readOnly"]);
  fireEvent.click(screen.getByRole("button", { name: LABELS["sheet.asText"] }));
  expect(run).toHaveBeenCalledWith("system.files/open-with", {
    uri,
    editor: "system.files/text-editor",
  });
  fireEvent.click(screen.getByRole("button", { name: LABELS["sheet.close"] }));
  expect(screen.queryByText(LABELS["sheet.readOnly"])).toBeNull();
});

test("Escape leaves the cells for the sheets, and for what comes after a table of one", async () => {
  start({ content: { read: vi.fn(async () => new Uint8Array(5)), write: vi.fn() } } as never);
  const Viewer = viewers().get(SHEET_VIEWER) as ComponentType<ComponentProps>;
  render(<Viewer {...propsFor({ uri: "resource://n/a.xlsx", title: "a.xlsx", rev: "1" })} />);
  const grid = await screen.findByText("grid");
  act(() => grid.focus());
  expect(fireEvent.keyDown(grid, { key: "Tab" })).toBe(true);
  expect(document.activeElement).toBe(grid);
  // the engine gives the keys back at a press outside its cells
  const outside = vi.fn();
  document.addEventListener("pointerdown", outside, true);
  expect(fireEvent.keyDown(grid, { key: "Escape" })).toBe(false);
  document.removeEventListener("pointerdown", outside, true);
  expect(outside).toHaveBeenCalledOnce();
  expect(document.activeElement?.getAttribute("role")).toBe("tab");
  expect(document.activeElement?.getAttribute("aria-selected")).toBe("true");
});

test("Escape in a menu of the cells, drawn elsewhere on the page, is the menu's", async () => {
  start({ content: { read: vi.fn(async () => new Uint8Array(5)), write: vi.fn() } } as never);
  const Viewer = viewers().get(SHEET_VIEWER) as ComponentType<ComponentProps>;
  render(<Viewer {...propsFor({ uri: "resource://n/a.xlsx", title: "a.xlsx", rev: "1" })} />);
  await screen.findByText("grid");
  const item = screen.getByRole("menuitem", { name: "Copy cell" });
  act(() => item.focus());
  expect(fireEvent.keyDown(item, { key: "Escape" })).toBe(true);
  expect(document.activeElement).toBe(item);
});

test("goes to the rows of another sheet, nowhere for a sheet there is not", async () => {
  start({ content: { read: vi.fn(async () => new Uint8Array(5)), write: vi.fn() } } as never);
  const Viewer = viewers().get(SHEET_VIEWER) as ComponentType<ComponentProps>;
  render(<Viewer {...propsFor({ uri: "resource://n/a.xlsx", title: "a.xlsx", rev: "1" })} />);
  await screen.findByText("grid");
  book.highlightRanges.mockClear();
  const paid = () => screen.getByRole("tab", { name: "Paid" }).getAttribute("aria-selected");
  act(() => told.goTo?.({ sheet: "Gone", startRow: 3 }));
  expect(paid()).toBe("false");
  expect(book.highlightRanges).not.toHaveBeenCalled();
  act(() => told.goTo?.({ sheet: "Paid", startRow: 41, endRow: 80 }));
  expect(paid()).toBe("true");
  expect(book.highlightRanges.mock.calls).toEqual([["'Paid'!41:80"]]);
});

test("goes to the rows of a CSV a line is in: a field may hold line breaks", async () => {
  const csv = 'name,note\na,"one\ntwo\nthree"\nb,x\nc,y\n';
  start({ content: { read: async () => new TextEncoder().encode(csv), write: vi.fn() } } as never);
  const Viewer = viewers().get(SHEET_VIEWER) as ComponentType<ComponentProps>;
  render(<Viewer {...propsFor({ uri: "resource://n/a.csv", title: "a.csv", rev: "1" })} />);
  await screen.findByText("grid");
  book.highlightRanges.mockClear();
  act(() => told.goTo?.({ startLine: 4, endLine: 6 }));
  expect(book.highlightRanges.mock.calls).toEqual([["'Costs'!2:4"]]);
  // what was found there: its cells alone, the one that was shown first
  act(() => told.goTo?.({ startLine: 1, endLine: 6, found: { pattern: "[xy]|two", near: "c,y" } }));
  expect(book.highlightRanges).toHaveBeenLastCalledWith(["'Costs'!B4", "'Costs'!B2", "'Costs'!B3"]);
  // until the reader moves on
  book.clearHighlightedRanges.mockClear();
  fireEvent.pointerDown(screen.getByText("grid"));
  fireEvent.pointerDown(screen.getByText("grid"));
  expect(book.clearHighlightedRanges).toHaveBeenCalledTimes(1);
  // no more there: the rows, as without it
  act(() => told.goTo?.({ startLine: 4, endLine: 6, found: { pattern: "gone" } }));
  expect(book.highlightRanges).toHaveBeenLastCalledWith("'Costs'!2:4");
});

test("goes to a slide once the first one is drawn, the last one for one there is not", async () => {
  start({ content: { read: vi.fn(async () => new Uint8Array(5)), write: vi.fn() } } as never);
  const Viewer = viewers().get(SLIDES_VIEWER) as ComponentType<ComponentProps>;
  render(<Viewer {...propsFor({ uri: "resource://n/a.pptx", title: "a.pptx", rev: "1" })} />);
  await screen.findByText("slides");
  const { onLoad, onSlideRendered } = deck.props;
  act(() => onLoad?.({ document: { slides: [{ nodes: [] }, { nodes: [] }, { nodes: [] }] } }));
  expect(told.goTo).toBeUndefined();
  act(() => onSlideRendered?.());
  act(() => told.goTo?.({ slide: 2 }));
  act(() => told.goTo?.({ slide: 9 }));
  expect(deck.goToSlide.mock.calls.map(([index]) => index)).toEqual([1, 2]);
});

test("the slides are in the View menu, and the slide asked for stays the one read", async () => {
  start({ content: { read: vi.fn(async () => new Uint8Array(5)), write: vi.fn() } } as never);
  const Viewer = viewers().get(SLIDES_VIEWER) as ComponentType<ComponentProps>;
  render(<Viewer {...propsFor({ uri: "resource://n/a.pptx", title: "a.pptx", rev: "1" })} />);
  await screen.findByText("slides");
  const { onLoad, onSlideChange } = deck.props;
  act(() => onLoad?.({ document: { slides: [{ nodes: [] }, { nodes: [] }, { nodes: [] }] } }));
  expect(told.tools.every((tool) => tool.menu === "view")).toBe(true);
  expect(entry("previous-page")).toMatchObject({ label: "Previous slide", enabled: false });
  act(() => entry("next-page")?.run?.());
  expect(deck.goToSlide).toHaveBeenLastCalledWith(1, expect.anything());
  act(() => told.outline?.go("3"));
  // the last slide cannot come to the top: the engine says another is read
  act(() => onSlideChange?.(1));
  expect(told.outline?.active).toBe("3");
  expect(entry("next-page")?.enabled).toBe(false);
  // until the reader scrolls
  fireEvent.wheel(screen.getByText("slides"));
  expect(told.outline?.active).toBe("2");
  expect(entry("thumbnails")?.pressed).toBe(false);
  act(() => entry("thumbnails")?.run?.());
  expect(entry("thumbnails")?.pressed).toBe(true);
  const level = () => entry("zoom")?.value as Extract<ToolValue, { type: "choice" }>;
  act(() => level().set("fit-page"));
  expect(level().is).toBe("fit-page");
});

test("a section of a Word document starts at its heading, its notes at the end", () => {
  const paragraph = (text: string, headingLevel?: number) => ({
    type: "paragraph",
    style: { headingLevel },
    children: [{ type: "text", text }],
  });
  const nodes = [
    paragraph("intro"),
    paragraph("Budget", 1),
    paragraph("text"),
    paragraph("Budget", 2),
  ] as unknown as Nodes;
  const starts = ["", "budget", "budget-2", "footnotes", "endnotes", "gone"].map((key) =>
    sectionStart(nodes, key),
  );
  expect(starts).toEqual(["start", 1, 3, "end", "end", undefined]);
  // each ends at the next heading
  expect([sectionEnd(nodes, "start"), sectionEnd(nodes, 1), sectionEnd(nodes, 3)]).toEqual([
    1, 3, 4,
  ]);
});

test("a file that cannot be read says so, in the view's language", async () => {
  start({ content: { read: vi.fn(async () => undefined), write: vi.fn() } } as never);
  const Viewer = viewers().get(SHEET_VIEWER) as ComponentType<ComponentProps>;
  const labels = { "viewer.failed": "Illisible." };
  render(<Viewer {...propsFor({ uri: "resource://n/a.xlsx", title: "a.xlsx", labels })} />);
  expect((await screen.findByRole("alert")).textContent).toBe("Illisible.");
});

test("zooming goes to the next step from the level in force, a fitted one's too", () => {
  const onZoom = vi.fn();
  const { result } = renderHook(() =>
    useViewTools(t, { zoom: { zoom: "fit-width", percent: 87.4, fits: true, onZoom } }),
  );
  const tool = (id: string) => result.current.find((one) => one.id === id);
  tool("zoom-in")?.run?.();
  expect(onZoom).toHaveBeenLastCalledWith(100);
  tool("zoom-out")?.run?.();
  expect(onZoom).toHaveBeenLastCalledWith(75);
  const level = tool("zoom")?.value;
  if (level?.type !== "choice") throw new Error("the zoom is a choice");
  expect(level.is).toBe("fit-width");
  expect(level.choices.map((c) => c.label)).toContain("87%");
  level.set("150");
  expect(onZoom).toHaveBeenLastCalledWith(150);
  level.set("fit-page");
  expect(onZoom).toHaveBeenLastCalledWith("fit-page");
});

test("the menu lists what other fragments offer on the file, and runs the chosen one", async () => {
  const uri = "resource://n/a.docx";
  const versions = { title: "Versions…", command: "x/versions", args: { uri } };
  const run = vi.fn(async (command: string) =>
    command === "x/versions" ? undefined : { actions: [versions] },
  );
  start({ run } as never);
  render(<OfferedActions t={t} uri={uri} />);
  fireEvent.keyDown(await screen.findByRole("button", { name: "More" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Versions…" }));
  expect(run).toHaveBeenLastCalledWith("x/versions", { uri });
});

test("without an offer, or when asking fails, there is no menu", async () => {
  for (const run of [
    vi.fn(async () => ({ actions: [] })),
    vi.fn(async () => Promise.reject(new Error("no such command"))),
  ]) {
    start({ run } as never);
    render(<OfferedActions t={t} uri="resource://n/a.docx" />);
    await waitFor(() => expect(run).toHaveBeenCalled());
    await Promise.resolve();
    expect(screen.queryByRole("button")).toBeNull();
    cleanup();
  }
});
