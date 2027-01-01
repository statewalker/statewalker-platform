// @vitest-environment jsdom
// The client half in jsdom: it reads both sides as the page's member and shows them side by side,
// says when there is nothing to compare, and reads them again at a new revision.

import { EditorView } from "@codemirror/view";
import type { EditorTool } from "@statewalker/core.sdk/client";
import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { activate, FileComparison, start } from "../client/client.js";
import { ReadSide, type Side, type SideText } from "../src/api.js";
import fragment from "../src/index.js";

// the page's toolbox, which has the controls
const told = vi.hoisted(() => ({ tools: [] as readonly EditorTool[] }));
vi.mock("@statewalker/core.shell.browser", async (original) => ({
  ...(await original<object>()),
  useDocument: (_id: string, { tools = [] }: Partial<typeof told>) => {
    told.tools = tools;
  },
}));

// jsdom measures nothing: CodeMirror's layout reads get empty rectangles
Range.prototype.getClientRects = () =>
  Object.assign([], { item: () => null }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

afterEach(cleanup);

const uri = "resource://p/notes.txt";
const model = {
  before: { uri, source: "s", version: "1", label: "Version 1" },
  after: { uri },
  rev: 1,
};
function propsFor(m: object): ComponentProps {
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockImplementation((() => m) as never);
  return { client, surfaceId: "c", props: {}, node: {} } as unknown as ComponentProps;
}
const entry = (id: string) => told.tools.find((tool) => tool.id === id);
/** Waits until the toolbox says `text`. */
const says = (text: string | RegExp) =>
  waitFor(() => {
    const value = entry("said")?.value;
    expect(value?.type === "text" && value.is).toMatch(text);
  });
/** The page's member, whose commands answer `sides`: the version, then the file now. */
function page(...sides: [SideText, SideText]) {
  const run = vi.fn(async (_id: string, { side }: { side: Side }) => sides[side.version ? 0 : 1]);
  start({ run } as never);
  return run;
}

test("the client half registers the component the fragment declares", () => {
  const names: string[] = [];
  activate({ component: (name: string) => names.push(name) } as never);
  expect(names).toEqual(fragment.client?.components);
});

test("both versions side by side, their changes counted; read again when the file changes", async () => {
  const run = page({ kind: "text", text: "one\ntwo\n" }, { kind: "text", text: "one\n2\n" });
  const view = render(<FileComparison {...propsFor(model)} />);
  await says("Changes: 1");
  expect(screen.getByText("Version 1")).toBeTruthy();
  expect(screen.getByText("Now")).toBeTruthy();
  expect(run).toHaveBeenCalledWith(ReadSide.id, { side: model.before });
  expect(entry("next-change")).toMatchObject({ label: "Next change", enabled: true });
  page({ kind: "text", text: "same" }, { kind: "text", text: "same" });
  view.rerender(<FileComparison {...propsFor({ ...model, rev: 2 })} />);
  await says("Both versions are the same.");
  page({ kind: "text", text: "a\nb" }, { kind: "text", text: "a\r\nb" });
  view.rerender(<FileComparison {...propsFor({ ...model, rev: 3 })} />);
  await says("Only the line endings differ.");
  page({ kind: "text", text: "é", encoding: "windows-1252" }, { kind: "text", text: "é" });
  view.rerender(<FileComparison {...propsFor({ ...model, rev: 4 })} />);
  await says("Both versions have the same text, in another encoding.");
});

test("documents with one text may differ otherwise, and what has none says so", async () => {
  page({ kind: "document", text: "a" }, { kind: "document", text: "a" });
  render(<FileComparison {...propsFor(model)} />);
  await says(/same text\. Formatting/);
  cleanup();
  page({ kind: "binary" }, { kind: "binary" });
  render(<FileComparison {...propsFor(model)} />);
  await screen.findByText(/no text to compare/);
  cleanup();
  page({ kind: "absent" }, { kind: "text", text: "new" });
  render(<FileComparison {...propsFor(model)} />);
  await screen.findByText("This version has no such file.");
});

test("a refusal is shown", async () => {
  start({ run: vi.fn(async () => Promise.reject(new Error("Not yours"))) } as never);
  render(<FileComparison {...propsFor(model)} />);
  await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Not yours"));
});

test("the View menu steps through the changes, when there are any", async () => {
  const lines = Array.from({ length: 30 }, (_, i) => `line ${i}`);
  const now = lines.map((l, i) => (i === 3 || i === 25 ? "changed" : l));
  page({ kind: "text", text: lines.join("\n") }, { kind: "text", text: now.join("\n") });
  const view = render(<FileComparison {...propsFor(model)} />);
  await says("Changes: 2");
  await waitFor(() => expect(entry("next-change")).toMatchObject({ menu: "view", enabled: true }));
  const after = EditorView.findFromDOM(
    view.container.querySelectorAll<HTMLElement>(".cm-editor")[1] as HTMLElement,
  ) as EditorView;
  const line = () => after.state.doc.lineAt(after.state.selection.main.head).number;
  act(() => entry("next-change")?.run?.());
  expect(line()).toBe(4);
  act(() => entry("next-change")?.run?.());
  expect(line()).toBe(26);
  act(() => entry("previous-change")?.run?.());
  expect(line()).toBe(4);
  page({ kind: "text", text: "same" }, { kind: "text", text: "same" });
  view.rerender(<FileComparison {...propsFor({ ...model, rev: 2 })} />);
  await says("Both versions are the same.");
  await waitFor(() => expect(entry("next-change")?.enabled).toBe(false));
});

test("in a narrow panel the two versions are one text, what went above what came", async () => {
  const width = vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(360);
  page({ kind: "text", text: "one\ntwo\n" }, { kind: "text", text: "one\n2\n" });
  const view = render(<FileComparison {...propsFor(model)} />);
  await says("Changes: 1");
  expect(view.container.querySelectorAll(".cm-editor")).toHaveLength(1);
  expect(view.container.querySelector(".cm-deletedChunk")?.textContent).toContain("two");
  // each heading has the sign of its lines: nothing stands left or right here (#1041)
  const signs = [...view.container.querySelectorAll('span[aria-hidden="true"]')];
  expect(signs.map((e) => e.textContent).filter((t) => /^[−+]$/.test(t ?? ""))).toEqual(["−", "+"]);
  width.mockRestore();
});
