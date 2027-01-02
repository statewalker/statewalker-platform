// @vitest-environment jsdom
// The editor's language by name or type, and an editor whose text from elsewhere is applied
// without being reported back as typing.

import { undo, undoDepth } from "@codemirror/commands";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import type { EditorTool, GoToPlace, SelectionPlace } from "@statewalker/core.sdk/client";
import { expect, test, vi } from "vitest";
import { createCodeEditor, languageOf } from "../src/code-editor.js";

test("a file's language: its extension wins, then its type, then plain text", () => {
  expect(languageOf("file:///notes/a.md")).toEqual({ id: "markdown", name: "Markdown" });
  expect(languageOf("resource://x/My%20File.TSX")).toEqual({
    id: "typescript",
    name: "TypeScript",
  });
  expect(languageOf("resource://x/data", "application/json; charset=utf-8").id).toBe("json");
  expect(languageOf("resource://x/report.sql")).toEqual({ id: "sql", name: "SQL" });
  expect(languageOf("resource://x/README").id).toBe("plaintext");
});

test("text from elsewhere is applied, not reported; typing is reported", () => {
  const parent = document.createElement("div");
  document.body.append(parent);
  const typed: string[] = [];
  const editor = createCodeEditor(parent, "one", languageOf("a.txt"), {
    onChange: (text) => typed.push(text),
  });
  editor.setText("one two");
  expect(editor.view.state.doc.toString()).toBe("one two");
  expect(typed).toEqual([]);
  editor.view.dispatch({ changes: { from: 0, insert: "> " } });
  expect(typed).toEqual(["> one two"]);
  editor.dispose();
});

test("Undo takes back one's own typing, never what someone else wrote (#915)", () => {
  const parent = document.createElement("div");
  document.body.append(parent);
  const editor = createCodeEditor(parent, "one\ntwo\n", languageOf("a.txt"), {
    onChange: () => undefined,
  });
  const { view } = editor;
  view.dispatch({
    changes: { from: view.state.doc.length, insert: "mine" },
    selection: { anchor: 12 },
    userEvent: "input.type",
  });
  // both lines at once: the cursor, after what is typed, stays there
  editor.setText("ONE\ntwo, theirs\nmine!");
  expect(view.state.selection.main.head).toBe("ONE\ntwo, theirs\nmine".length);
  undo(view);
  expect(view.state.doc.toString()).toBe("ONE\ntwo, theirs\n!");
  undo(view);
  expect(view.state.doc.toString()).toBe("ONE\ntwo, theirs\n!");
  editor.dispose();
});

test("a text from elsewhere with Windows line ends adds no line of its own", () => {
  const parent = document.createElement("div");
  document.body.append(parent);
  const editor = createCodeEditor(parent, "one\r\ntwo\r\nthree", languageOf("a.txt"), {
    onChange: () => undefined,
  });
  editor.setText("one\r\n2\r\nthree");
  expect(editor.view.state.doc.toString()).toBe("one\n2\nthree");
  editor.setText("one\r2\rthree\r");
  expect(editor.view.state.doc.toString()).toBe("one\n2\nthree\n");
  editor.dispose();
});

test("goes to a line of the text, the last one for a line past its end", () => {
  const parent = document.createElement("div");
  document.body.append(parent);
  let go: GoToPlace | undefined;
  const editor = createCodeEditor(
    parent,
    "one\ntwo\nthree",
    languageOf("a.txt"),
    { onChange: () => undefined },
    { places: (told) => (go = told) },
  );
  const line = () => {
    const { doc, selection } = editor.view.state;
    return doc.lineAt(selection.main.head).number;
  };
  go?.({ startLine: 2 });
  expect(line()).toBe(2);
  go?.({ page: 3 });
  expect(line()).toBe(2);
  go?.({ startLine: 90 });
  expect(line()).toBe(3);
  // asked for before the text came
  editor.setText("");
  go?.({ startLine: 2 });
  editor.setText("one\ntwo\nthree");
  expect(line()).toBe(2);
  editor.setText("one\ntwo\nthree\nfour");
  expect(line()).toBe(2);
  editor.dispose();
});

test("marks what was found at a place, until the reader moves on; never in the text", () => {
  const parent = document.createElement("div");
  document.body.append(parent);
  let go: GoToPlace | undefined;
  const onChange = vi.fn();
  const editor = createCodeEditor(
    parent,
    "a lamp\n\nthe lamp\nLamps in the harbour\n\na lamp",
    languageOf("a.txt"),
    { onChange },
    { places: (told) => (go = told) },
  );
  const marks = () => [...parent.querySelectorAll(".cm-found")].map((m) => m.textContent);
  const nearest = () => parent.querySelector(".cm-found-nearest")?.textContent;
  const found = { pattern: "lamps?", flags: "iu", near: "lamps in the harbour" };
  go?.({ startLine: 3, endLine: 4, found });
  expect(marks()).toEqual(["lamp", "Lamps"]);
  expect(nearest()).toBe("Lamps");
  const { state } = editor.view;
  expect(state.doc.lineAt(state.selection.main.head).number).toBe(4);
  // another writer's text leaves them
  editor.setText("new\na lamp\n\nthe lamp\nLamps in the harbour\n\na lamp");
  expect(marks()).toEqual(["lamp", "Lamps"]);
  parent.querySelector(".cm-content")?.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  expect(marks()).toEqual([]);
  // in all of it where no line is told
  go?.({ found });
  expect(marks()).toHaveLength(4);
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  expect(marks()).toEqual([]);
  go?.({ found });
  editor.view.dispatch({ changes: { from: 0, insert: "x" }, userEvent: "input.type" });
  expect(marks()).toEqual([]);
  // no more there: the line, and nothing marked
  go?.({ startLine: 2, found: { pattern: "gone" } });
  expect(marks()).toEqual([]);
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(undoDepth(editor.view.state)).toBe(1);
  editor.dispose();
});

test("an editing fragment adds its own extensions (completions, problems, hover)", () => {
  const parent = document.createElement("div");
  document.body.append(parent);
  const seen: string[] = [];
  const editor = createCodeEditor(
    parent,
    "a",
    languageOf("a.ts"),
    { onChange: () => undefined },
    {
      extensions: [
        EditorView.updateListener.of((u) => {
          if (u.docChanged) seen.push(u.state.doc.toString());
        }),
      ],
    },
  );
  editor.view.dispatch({ changes: { from: 1, insert: "b" } });
  expect(seen).toEqual(["ab"]);
  editor.dispose();
});

test("its tools: Undo and Redo as there is something to undo, and an editing fragment's own", () => {
  const parent = document.createElement("div");
  document.body.append(parent);
  const told: (readonly EditorTool[])[] = [];
  const own = { id: "bold", label: "Bold", run() {} };
  const editor = createCodeEditor(
    parent,
    "one",
    languageOf("a.md"),
    { onChange() {}, onSave() {} },
    { tools: (t) => told.push(t), more: [own] },
  );
  const tool = (id: string) => told.at(-1)?.find((t) => t.id === id);
  expect(told.at(-1)?.map((t) => t.id)).toEqual([
    "save",
    "undo",
    "redo",
    "find",
    "go-to-line",
    "fold-all",
    "unfold-all",
    "bold",
    // in the page's status bar
    "position",
    "language",
  ]);
  expect([tool("undo")?.enabled, tool("redo")?.enabled]).toEqual([false, false]);
  editor.view.dispatch({ changes: { from: 0, insert: "> " } });
  editor.view.dispatch({ changes: { from: 0, insert: "> " } });
  expect(told).toHaveLength(2); // told again only as that changes
  tool("undo")?.run?.();
  expect(editor.view.state.doc.toString()).toBe("one");
  expect([tool("undo")?.enabled, tool("redo")?.enabled]).toEqual([false, true]);
  editor.dispose();
});

test("the lines that differ from the file's base version are marked, as they are typed", async () => {
  const parent = document.createElement("div");
  document.body.append(parent);
  const base = { text: "one\r\ntwo\r\nthree\r\nfour\r\nfive" as string | undefined };
  const editor = createCodeEditor(
    parent,
    "one\n2\nthree\nfour\nfive",
    languageOf("a.txt"),
    { onChange: () => undefined },
    { baseline: async () => base.text },
  );
  const bars = () =>
    [...parent.querySelectorAll(".cm-changes .cm-change")].map((e) =>
      e.className.replace(/.*cm-change-(\S+).*/, "$1"),
    );
  await vi.waitFor(() => expect(bars()).toEqual(["changed"]), 5_000);
  const { view } = editor;
  view.dispatch({ changes: { from: view.state.doc.length, insert: "\nsix" } });
  expect(bars()).toEqual(["changed", "added"]);
  const four = view.state.doc.line(4);
  view.dispatch({ changes: { from: four.from, to: four.to + 1 } });
  expect(bars()).toEqual(["changed", "removed", "added"]);
  // a commit moved the base
  base.text = view.state.doc.toString();
  editor.rebase();
  await vi.waitFor(() => expect(bars()).toEqual([]));
  editor.dispose();
});

test("the status bar follows the cursor once it rests; an act runs by its menu and its key", async () => {
  const told: (readonly EditorTool[])[] = [];
  const act = vi.fn();
  const editor = createCodeEditor(
    document.body,
    "one\ntwo",
    languageOf("a.ts"),
    { onChange() {} },
    {
      tools: (t) => told.push(t),
      acts: [{ id: "format", label: "Format", key: "Shift+Alt+F", menuOnly: true, run: act }],
      status: () => [{ id: "problems", label: "2", menu: "statusbar", run() {} }],
    },
  );
  const status = () => told.at(-1)?.filter((t) => t.menu === "statusbar");
  expect(status()?.map((t) => t.id)).toEqual(["problems", "position", "language"]);
  editor.view.dispatch({ selection: { anchor: 6 } });
  await vi.waitFor(() =>
    expect(status()?.[1]?.label).toEqual([
      "tools.position",
      "Ln {line}, Col {column}",
      { line: 2, column: 3 },
    ]),
  );
  expect(told).toHaveLength(2);
  told
    .at(-1)
    ?.find((t) => t.id === "format")
    ?.run?.();
  const key = new KeyboardEvent("keydown", { key: "F", shiftKey: true, altKey: true, keyCode: 70 });
  expect(runScopeHandlers(editor.view, key, "editor")).toBe(true);
  expect(act.mock.calls).toEqual([[editor.view], [editor.view]]);
  editor.dispose();
});

test("code closes the brackets it opens; a text does not", () => {
  const typed = (name: string) => {
    const editor = createCodeEditor(document.body, "", languageOf(name), { onChange() {} });
    const { view } = editor;
    // as the browser gives what is typed
    const taken = view.state
      .facet(EditorView.inputHandler)
      .some((h) => h(view, 0, 0, "(", () => view.state.update({})));
    const text = taken ? view.state.doc.toString() : "(";
    editor.dispose();
    return text;
  };
  expect(typed("a.ts")).toBe("()");
  expect(typed("a.txt")).toBe("(");
});

test("walking through the page with Tab changes no text; Tab indents once the person works in it", () => {
  const parent = document.createElement("div");
  const before = document.body.appendChild(document.createElement("button"));
  document.body.append(parent);
  const editor = createCodeEditor(parent, "one", languageOf("a.ts"), { onChange: () => undefined });
  const tab = () =>
    runScopeHandlers(editor.view, new KeyboardEvent("keydown", { key: "Tab" }), "editor");
  const text = () => editor.view.state.doc.toString();
  before.focus();
  before.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
  editor.view.focus();
  editor.view.contentDOM.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true, keyCode: 9 }),
  );
  expect(text()).toBe("one");
  editor.view.dispatch({ selection: { anchor: 1 }, userEvent: "select" });
  editor.view.contentDOM.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true, keyCode: 9 }),
  );
  expect(text()).not.toBe("one");
  expect(tab()).toBe(true);
  editor.dispose();
});

test("for one who only reads: nothing to save or change, the rest of its tools there", () => {
  const parent = document.createElement("div");
  document.body.append(parent);
  let tools: readonly EditorTool[] = [];
  const editor = createCodeEditor(
    parent,
    "one",
    languageOf("a.txt"),
    { onChange: vi.fn(), onSave: vi.fn() },
    {
      readOnly: true,
      tools: (given) => {
        tools = given;
      },
      more: [{ id: "bold", label: "Bold", run: vi.fn() }],
    },
  );
  expect(editor.view.state.readOnly).toBe(true);
  const ids = tools.map((tool) => tool.id);
  for (const id of ["save", "undo", "redo", "bold"]) expect(ids).not.toContain(id);
  expect(ids).toContain("find");
  // others' changes still come
  editor.setText("one two");
  expect(editor.view.state.doc.toString()).toBe("one two");
  editor.dispose();
});

test("an editor of paragraphs tells where the one with the cursor is; not one that only reads", () => {
  const parent = document.createElement("div");
  document.body.append(parent);
  const told: SelectionPlace[] = [];
  const start = (readOnly: boolean) =>
    createCodeEditor(
      parent,
      "# One\n\ntwo\nthree\n\nfour",
      languageOf("a.md"),
      { onChange: () => undefined },
      { readOnly, selection: (place) => told.push(place) },
    );
  const editor = start(false);
  expect(told.at(-1)).toMatchObject({ kind: "text", within: editor.view.scrollDOM });
  const blocks = vi.spyOn(editor.view, "lineBlockAt");
  editor.view.dispatch({ selection: { anchor: "# One\n\ntwo\nth".length } });
  told.at(-1)?.rect();
  // from the start of "two" to the end of "three"
  expect(blocks.mock.calls.slice(-2).map(([at]) => at)).toEqual([7, 16]);
  editor.dispose();
  told.length = 0;
  start(true).dispose();
  expect(told).toEqual([]);
});
