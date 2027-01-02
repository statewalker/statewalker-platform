// @vitest-environment jsdom
// The client half (client/client.ts) on a page's renderer in jsdom, the runtime played by a fake
// `run`: the TypeScript editor draws the file's text, sends what is typed as the shared draft and
// Mod-S as `save`; its language server is the fragment's `lsp` command, run with the editor's unsaved
// text, a new name is `RenameSymbol`, references are listed by the page's picker, and a command that
// fails leaves the editor without an answer rather than with an error.

import { EditorView, runScopeHandlers } from "@codemirror/view";
import type { EditorTool } from "@statewalker/core.sdk/client";
import { openPicker, type PickerItem } from "@statewalker/core.shell.browser";
import { breakpointsOf } from "@statewalker/system.files/breakpoints";
import { expect, test, vi } from "vitest";
import { activate, type Run, typeScriptHelp } from "../client/client.js";
import { LanguageServerRequest, RenameSymbol, TYPESCRIPT_EDITOR } from "../src/api.js";

vi.mock("@statewalker/core.shell.browser", () => ({ openPicker: vi.fn() }));

const URI = "resource://notes/web/src/main.ts";
const OTHER = "resource://notes/web/src/greet.ts";

// jsdom measures nothing: CodeMirror's layout reads get empty rectangles
const noRects = () => Object.assign([], { item: () => null }) as unknown as DOMRectList;
Range.prototype.getClientRects = noRects;
Range.prototype.getBoundingClientRect = () => new DOMRect();

/** A fake runtime: answers by the protocol's method, or by command id, and keeps what was run. */
function runtime(answers: Record<string, unknown>) {
  const calls: [string, Record<string, unknown>][] = [];
  const run: Run = async (command, args) => {
    const asked = args as Record<string, unknown>;
    const lsp = command === LanguageServerRequest.id;
    const name = lsp ? String(asked.method) : command;
    calls.push([name, asked]);
    if (!(name in answers)) throw new Error(`404 ${name}`);
    return lsp ? { result: answers[name] } : answers[name];
  };
  return { run, calls };
}

/** The editor of `text` on a page, and its tools by id. */
function editorOf(text: string, run: Run, more: object = {}) {
  // biome-ignore lint/suspicious/noExplicitAny: the renderer's component, as the page defines it
  let render: any;
  activate({ define: (_name, r) => (render = r) } as Parameters<typeof activate>[0]);
  let tools: readonly EditorTool[] = [];
  const instance = render(
    { text, uri: URI, newName: "Neuer Name" },
    { run, write: () => {}, action: () => {}, tools: (t: typeof tools) => (tools = t), ...more },
  );
  document.body.append(instance.element);
  const view = EditorView.findFromDOM(instance.element.querySelector(".cm-editor")) as EditorView;
  return {
    view,
    tool: (id: string) => tools.find((t) => t.id === id),
    dispose: () => instance.dispose(),
  };
}

const at = (line: number, character: number) => {
  const place = { line, character };
  return { start: place, end: place };
};

test("code inside another file is asked about between the code around it, in its own lines", async () => {
  const { run, calls } = runtime({
    "textDocument/diagnostic": {
      items: [
        { range: at(0, 0), severity: 1, message: "In a cell above" },
        { range: { ...at(2, 6), end: { line: 2, character: 7 } }, severity: 1, message: "Its own" },
        { range: at(4, 0), severity: 1, message: "In a cell below" },
      ],
    },
  });
  const { extensions, dispose } = typeScriptHelp({
    uri: "resource://notes/costs.md",
    language: "typescript",
    around: () => ({ before: "const a = 1;\nconst b = 2;", after: "const z = a;" }),
    run,
  });
  const view = new EditorView({ doc: "const c: string = a;", extensions, parent: document.body });
  await vi.waitFor(() => expect(view.dom.querySelectorAll(".cm-lintRange-error")).toHaveLength(1), {
    timeout: 3000,
  });
  expect(calls[0]?.[1]).toMatchObject({
    uri: "resource://notes/costs.md",
    language: "typescript",
    text: "const a = 1;\nconst b = 2;\nconst c: string = a;\n;const z = a;",
  });
  view.destroy();
  dispose();
});

test("problems are the runtime's, of the unsaved text, and counted", async () => {
  const { run, calls } = runtime({
    "textDocument/diagnostic": {
      items: [{ range: at(0, 6), severity: 1, code: 2322, source: "ts", message: "Not a string" }],
    },
  });
  const { view, tool, dispose } = editorOf("const a: string = 1;", run);
  await vi.waitFor(() => expect(tool("problems")?.label).toBe("1"));
  expect(calls).toContainEqual([
    "textDocument/diagnostic",
    expect.objectContaining({ uri: URI, text: "const a: string = 1;" }),
  ]);
  view.dispatch({ changes: { from: 0, insert: "// " } });
  await vi.waitFor(() => expect(calls.at(-1)?.[1].text).toBe("// const a: string = 1;"), {
    timeout: 3000,
  });
  dispose();
});

test("the problems are asked for again when another source of the project changes", async () => {
  const { run, calls } = runtime({ "textDocument/diagnostic": { items: [] } });
  let changed: (uri: string) => void = () => undefined;
  const stop = vi.fn();
  const watch = vi.fn((_uri: string, told: typeof changed) => {
    changed = told;
    return stop;
  });
  const { dispose } = editorOf("greet();", run, { watch });
  expect(watch).toHaveBeenCalledWith("resource://notes/", expect.any(Function));
  await vi.waitFor(() => expect(calls).toHaveLength(1));
  changed("resource://notes/plan.md");
  changed(URI);
  changed(OTHER);
  await vi.waitFor(() => expect(calls).toHaveLength(2), { timeout: 3000 });
  dispose();
  expect(stop).toHaveBeenCalled();
});

test("definition and references: another file opens at its line, references by the picker", async () => {
  const { run } = runtime({
    "textDocument/definition": [{ uri: OTHER, range: at(4, 0) }],
    "textDocument/references": [
      { uri: URI, range: at(1, 0), text: "line 2" },
      { uri: OTHER, range: at(2, 0), text: "line 3" },
    ],
  });
  const open = vi.fn(async () => undefined);
  const { view, tool, dispose } = editorOf("const a = 1;\na;", run, { open });
  tool("definition")?.run?.();
  await vi.waitFor(() => expect(open).toHaveBeenCalledWith(OTHER, { place: { startLine: 5 } }));
  tool("references")?.run?.();
  await vi.waitFor(() => expect(openPicker).toHaveBeenCalled());
  const items = (await vi.mocked(openPicker).mock.lastCall?.[0].items()) as PickerItem[];
  expect(items.map((i) => [i.label, i.detail])).toEqual([
    ["line 2", "web/src/main.ts:2"],
    ["line 3", "web/src/greet.ts:3"],
  ]);
  const choose = (i: number) => {
    const go = items[i]?.choose;
    if (typeof go === "function") go();
  };
  choose(0);
  expect(view.state.selection.main.head).toBe(13);
  choose(1);
  expect(open).toHaveBeenLastCalledWith(OTHER, { place: { startLine: 3 } });
  dispose();
});

test("rename: the fragment's command, asked over the text; this file changes in the editor", async () => {
  const { run, calls } = runtime({
    [RenameSymbol.id]: {
      files: [URI],
      edits: [
        { from: 6, to: 7, text: "total" },
        { from: 13, to: 14, text: "total" },
      ],
    },
  });
  const { view, tool, dispose } = editorOf("const a = 1;\na;", run);
  view.dispatch({ selection: { anchor: 14 } });
  tool("rename")?.run?.();
  const form = view.dom.querySelector("form") as HTMLFormElement;
  expect(form.textContent).toContain("Neuer Name");
  const input = form.elements.namedItem("name") as HTMLInputElement;
  expect(input.value).toBe("a");
  input.value = "total";
  form.dispatchEvent(new Event("submit", { cancelable: true }));
  await vi.waitFor(() => expect(view.state.doc.toString()).toBe("const total = 1;\ntotal;"));
  expect(calls.filter(([name]) => name === RenameSymbol.id)).toEqual([
    [RenameSymbol.id, { uri: URI, text: "const a = 1;\na;", offset: 13, name: "total" }],
  ]);
  dispose();
});

test("a command that fails is no problem, no place and no error", async () => {
  const { run, calls } = runtime({});
  const open = vi.fn();
  const { tool, dispose } = editorOf("x.", run, { open });
  tool("definition")?.run?.();
  await vi.waitFor(() => expect(calls.length).toBeGreaterThan(1));
  await new Promise((go) => setTimeout(go, 20));
  expect(open).not.toHaveBeenCalled();
  expect(tool("problems")).toBeUndefined();
  dispose();
});

test("the editor component: the file's text, typing as the draft, Mod-S as save", async () => {
  // biome-ignore lint/suspicious/noExplicitAny: the renderer's component, as the page defines it
  let render: any;
  activate({
    define: (name, r, props) => {
      expect(name).toBe(TYPESCRIPT_EDITOR);
      expect(props).toEqual(["text", "uri", "base", "newName", "rename"]);
      render = r;
    },
  });
  const writes: [string, unknown][] = [];
  const actions: string[] = [];
  const { run } = runtime({
    "textDocument/definition": [
      { uri: URI, range: { start: { line: 0, character: 13 }, end: { line: 0, character: 13 } } },
    ],
  });
  let tools: readonly EditorTool[] = [];
  const instance = render(
    { text: "export const a = 1;\n", uri: URI },
    {
      run,
      content: { read: async () => undefined, write: async () => undefined },
      write: (prop: string, value: unknown) => writes.push([prop, value]),
      action: (name: string) => actions.push(name),
      tools: (given: readonly EditorTool[]) => (tools = given),
    },
  );
  document.body.append(instance.element);
  const view = EditorView.findFromDOM(instance.element.querySelector(".cm-editor") as HTMLElement);
  expect(view?.state.doc.toString()).toBe("export const a = 1;\n");
  view?.dispatch({ changes: { from: 17, to: 18, insert: "2" } });
  // Mod-S: the draft is written at once, then saved
  const key = new KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true });
  expect(view && runScopeHandlers(view, key, "editor")).toBe(true);
  expect(writes.at(-1)).toEqual(["text", "export const a = 2;\n"]);
  expect(actions).toEqual(["save"]);
  // the Edit menu's Go to Definition, from the cursor
  const definition = tools.find((tool) => tool.id === "definition");
  expect(definition).toMatchObject({ menu: "edit", key: "F12" });
  definition?.run?.();
  await vi.waitFor(() => expect(view?.state.selection.main.head).toBe(13));
  // the Run menu's breakpoint, at the cursor, and by its key
  const breakpoint = tools.find((tool) => tool.id === "breakpoint");
  expect(breakpoint).toMatchObject({ menu: "run", key: "F9" });
  breakpoint?.run?.();
  expect(breakpointsOf(URI)).toEqual([1]);
  const f9 = new KeyboardEvent("keydown", { key: "F9", bubbles: true });
  expect(view && runScopeHandlers(view, f9, "editor")).toBe(true);
  expect(breakpointsOf(URI)).toEqual([]);
  // where the cursor is, for the status bar
  expect(tools.find((tool) => tool.id === "language")?.label).toBe("TypeScript");
  await vi.waitFor(() =>
    expect(tools.find((tool) => tool.id === "position")?.label).toEqual([
      "tools.position",
      "Ln {line}, Col {column}",
      { line: 1, column: 14 },
    ]),
  );
  instance.dispose();
});
