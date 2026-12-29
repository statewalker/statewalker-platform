// @vitest-environment jsdom
// The client half (client/client.ts) on a page's renderer in jsdom, the runtime played by a fake
// `run`: the TypeScript editor draws the file's text, sends what is typed as the shared draft and
// Mod-S as `save`; completions, problems, hover and definitions are the fragment's commands, run
// with the editor's unsaved text, and a failing command is no completion rather than an error.

import { CompletionContext } from "@codemirror/autocomplete";
import { EditorState } from "@codemirror/state";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import type { EditorTool } from "@statewalker/core.sdk/client";
import { openPicker, type PickerItem } from "@statewalker/core.shell.browser";
import { OpenResource } from "@statewalker/system.files/api";
import { breakpointsOf } from "@statewalker/system.files/breakpoints";
import { expect, test, vi } from "vitest";
import {
  activate,
  completionSource,
  findReferences,
  formatDocument,
  goToDefinition,
  hoverSource,
  lintSource,
  type Run,
  renameSymbol,
} from "../client/client.js";
import {
  Completions,
  DefinitionAt,
  Diagnostics,
  FormatText,
  QuickInfoAt,
  ReferencesAt,
  RenameSymbol,
  TYPESCRIPT_EDITOR,
} from "../src/api.js";

vi.mock("@statewalker/core.shell.browser", () => ({ openPicker: vi.fn() }));

const URI = "resource://notes/web/src/main.ts";

// jsdom measures nothing: CodeMirror's layout reads get empty rectangles
const noRects = () => Object.assign([], { item: () => null }) as unknown as DOMRectList;
Range.prototype.getClientRects = noRects;
Range.prototype.getBoundingClientRect = () => new DOMRect();

/** A fake runtime: answers by command id, and keeps what was run. */
function runtime(answers: Record<string, unknown>) {
  const calls: [string, Record<string, unknown>][] = [];
  const run: Run = async (command, args) => {
    calls.push([command, args as Record<string, unknown>]);
    if (!(command in answers)) throw new Error(`404 ${command}`);
    return answers[command];
  };
  return { run, calls };
}

const viewOf = (doc: string) => {
  const parent = document.createElement("div");
  document.body.append(parent);
  return new EditorView({ parent, state: EditorState.create({ doc }) });
};

test("completions: after a dot, from the runtime, with the unsaved text and the cursor", async () => {
  const { run, calls } = runtime({
    [Completions.id]: { from: 9, entries: [{ name: "title", kind: "property" }] },
  });
  const doc = "document.";
  const state = EditorState.create({ doc });
  const result = await completionSource(run, URI)(new CompletionContext(state, doc.length, false));
  expect(result?.from).toBe(9);
  expect(result?.options).toEqual([{ label: "title", type: "property", detail: "property" }]);
  expect(calls).toEqual([[Completions.id, { uri: URI, text: doc, offset: 9 }]]);

  // nothing typed and no dot: not asked
  const idle = await completionSource(run, URI)(new CompletionContext(state, 0, false));
  expect(idle).toBeNull();
  expect(calls).toHaveLength(1);
});

test("a command that fails is no completion, no problem and no hover, never an error", async () => {
  const { run } = runtime({});
  const doc = "x.";
  const state = EditorState.create({ doc });
  expect(await completionSource(run, URI)(new CompletionContext(state, 2, true))).toBeNull();
  const view = viewOf(doc);
  expect(await lintSource(run, URI)(view)).toEqual([]);
  expect(await hoverSource(run, URI)(view, 0)).toBeNull();
  expect(await goToDefinition(run, URI, view, 0)).toBeUndefined();
  view.destroy();
});

test("problems: the runtime's diagnostics, kept inside the text as it is now", async () => {
  const { run, calls } = runtime({
    [Diagnostics.id]: {
      diagnostics: [
        { from: 6, to: 7, severity: "error", code: 2322, message: "Type 'number' is not…" },
        { from: 40, to: 50, severity: "warning", code: 6133, message: "unused" },
      ],
    },
  });
  const view = viewOf("const a: string = 1;");
  expect(await lintSource(run, URI)(view)).toEqual([
    { from: 6, to: 7, severity: "error", message: "Type 'number' is not…", source: "ts(2322)" },
    { from: 20, to: 20, severity: "warning", message: "unused", source: "ts(6133)" },
  ]);
  expect(calls[0]).toEqual([Diagnostics.id, { uri: URI, text: "const a: string = 1;" }]);
  view.destroy();
});

test("hover: the type and the documentation of what the pointer is over", async () => {
  const { run } = runtime({
    [QuickInfoAt.id]: {
      info: {
        from: 0,
        to: 5,
        line: 1,
        column: 1,
        text: "function greet(): string",
        documentation: "Says hi.",
      },
    },
  });
  const view = viewOf("greet();");
  const tooltip = await hoverSource(run, URI)(view, 2);
  expect(tooltip).toMatchObject({ pos: 0, end: 5 });
  if (!tooltip) throw new Error("no tooltip");
  const { dom } = tooltip.create(view) as { dom: HTMLElement };
  expect(dom.textContent).toBe("function greet(): stringSays hi.");
  view.destroy();
});

test("go to definition: in this file the cursor moves; in another, that file opens", async () => {
  const here = runtime({
    [DefinitionAt.id]: {
      definitions: [{ name: "a", kind: "const", uri: URI, offset: 6, line: 1, column: 7 }],
    },
  });
  const view = viewOf("const a = 1;\na;");
  await goToDefinition(here.run, URI, view, 14);
  expect(view.state.selection.main.head).toBe(6);

  const other = "resource://notes/web/src/greet.ts";
  const there = runtime({
    [DefinitionAt.id]: {
      definitions: [{ name: "greet", kind: "function", uri: other, offset: 0, line: 1, column: 1 }],
    },
    [OpenResource.id]: { surfaceId: `editor:${other}` },
  });
  await goToDefinition(there.run, URI, view, 14);
  expect(there.calls.at(-1)).toEqual([OpenResource.id, { uri: other }]);
  // where the page has tabs, at its line
  const opened = vi.fn(async () => undefined);
  await goToDefinition(there.run, URI, view, 14, opened);
  expect(opened).toHaveBeenCalledWith(other, { place: { startLine: 1 } });
  // a library's declaration goes nowhere
  const lib = runtime({
    [DefinitionAt.id]: {
      definitions: [
        { name: "document", kind: "var", lib: "lib.dom.d.ts", offset: 0, line: 1, column: 1 },
      ],
    },
  });
  expect(await goToDefinition(lib.run, URI, view, 0)).toBeUndefined();
  expect(lib.calls).toHaveLength(1);
  view.destroy();
});

test("references: listed by the page's picker, each going to its place", async () => {
  const other = "resource://notes/web/src/greet.ts";
  const place = (uri: string, offset: number, line: number) => ({
    uri,
    path: uri.slice("resource://notes/web/".length),
    offset,
    line,
    column: 1,
    text: `line ${line}`,
  });
  const { run, calls } = runtime({
    [ReferencesAt.id]: { references: [place(URI, 13, 2), place(other, 40, 3)] },
  });
  const view = viewOf("const a = 1;\na;");
  view.dispatch({ selection: { anchor: 6 } });
  const opened = vi.fn(async () => undefined);
  await findReferences(run, URI, view, opened);
  expect(calls[0]?.[1]).toMatchObject({ uri: URI, offset: 6 });
  const picker = vi.mocked(openPicker).mock.lastCall?.[0];
  const items = (await picker?.items()) as PickerItem[];
  expect(items.map((i) => [i.label, i.detail])).toEqual([
    ["line 2", "src/main.ts:2"],
    ["line 3", "src/greet.ts:3"],
  ]);
  const choose = (i: number) => {
    const act = items[i]?.choose;
    if (typeof act === "function") act();
  };
  choose(0);
  expect(view.state.selection.main.head).toBe(13);
  choose(1);
  expect(opened).toHaveBeenCalledWith(other, { place: { startLine: 3 } });
  view.destroy();
});

test("rename: asked over the text with the name it has; this file changes in the editor", async () => {
  const { run, calls } = runtime({
    [RenameSymbol.id]: {
      files: [URI],
      edits: [
        { from: 6, to: 7, text: "total" },
        { from: 13, to: 14, text: "total" },
      ],
    },
  });
  const view = viewOf("const a = 1;\na;");
  view.dispatch({ selection: { anchor: 14 } });
  const ask = (name: string) => {
    renameSymbol(run, URI, view, "New name");
    const form = view.dom.querySelector("form") as HTMLFormElement;
    const input = form.elements.namedItem("name") as HTMLInputElement;
    expect(form.textContent).toContain("New name");
    expect(input.value).toBe("a");
    input.value = name;
    form.dispatchEvent(new Event("submit", { cancelable: true }));
  };
  ask("a"); // the same name: nothing to do
  ask("total");
  await vi.waitFor(() => expect(view.state.doc.toString()).toBe("const total = 1;\ntotal;"));
  expect(calls).toEqual([
    [RenameSymbol.id, { uri: URI, text: "const a = 1;\na;", offset: 13, name: "total" }],
  ]);
  view.destroy();
});

test("format: the runtime's edits, unless the text moved on meanwhile", async () => {
  const { run } = runtime({ [FormatText.id]: { edits: [{ from: 1, to: 3, text: " " }] } });
  const view = viewOf("a  b");
  await formatDocument(run, URI, view);
  expect(view.state.doc.toString()).toBe("a b");
  const formatting = formatDocument(run, URI, view);
  view.dispatch({ changes: { from: 0, insert: "// " } });
  await formatting;
  expect(view.state.doc.toString()).toBe("// a b");
  view.destroy();
});

test("the editor component: the file's text, typing as the draft, Mod-S as save", async () => {
  // biome-ignore lint/suspicious/noExplicitAny: the renderer's component, as the page defines it
  let render: any;
  activate({
    define: (name, r, props) => {
      expect(name).toBe(TYPESCRIPT_EDITOR);
      expect(props).toEqual(["text", "uri", "base", "newName"]);
      render = r;
    },
  });
  const writes: [string, unknown][] = [];
  const actions: string[] = [];
  const { run } = runtime({
    [Diagnostics.id]: { diagnostics: [] },
    [DefinitionAt.id]: {
      definitions: [{ name: "a", kind: "const", uri: URI, offset: 13, line: 1, column: 14 }],
    },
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
  definition?.run();
  await vi.waitFor(() => expect(view?.state.selection.main.head).toBe(13));
  // the Run menu's breakpoint, at the cursor, and by its key
  const breakpoint = tools.find((tool) => tool.id === "breakpoint");
  expect(breakpoint).toMatchObject({ menu: "run", key: "F9" });
  breakpoint?.run();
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
