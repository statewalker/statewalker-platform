// @vitest-environment jsdom
// What an editor keeps of its view and starts from (statewalker-platform#746): its cursor, its
// folds and what can be undone; with a text that changed meanwhile, never that text's.

import { undo } from "@codemirror/commands";
import { foldEffect, foldedRanges } from "@codemirror/language";
import type { InstanceState } from "@statewalker/core.sdk/client";
import { afterEach, expect, test } from "vitest";
import { type CodeEditor, createCodeEditor, languageOf } from "../src/code-editor.js";

/** A view's state as the page keeps it: JSON, over the editor's times. */
function kept(parts: Record<string, unknown> = {}) {
  let changes = 0;
  const state: InstanceState = {
    get: (part) => parts[part],
    keep: (part, read) => () => {
      parts[part] = JSON.parse(JSON.stringify(read() ?? null)) ?? undefined;
    },
    changed: () => void changes++,
  };
  return { state, parts, changes: () => changes };
}

const editors: CodeEditor[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) editor.dispose();
});

const TEXT = "one\n{\n  two\n}\nthree";
const open = (text: string, state: InstanceState, typed: string[] = []) => {
  const parent = document.createElement("div");
  document.body.append(parent);
  const editor = createCodeEditor(
    parent,
    text,
    languageOf("a.js"),
    { onChange: (now) => typed.push(now) },
    { state },
  );
  editors.push(editor);
  return editor;
};
const folds = (
  view: Parameters<typeof undo>[0] & { state: Parameters<typeof foldedRanges>[0] },
) => {
  const all: [number, number][] = [];
  foldedRanges(view.state).between(0, view.state.doc.length, (a, b) => void all.push([a, b]));
  return all;
};

/** An editor of `TEXT` in which "!" was typed at its end, some folded, and a word selected. */
function used() {
  const { state, parts, changes } = kept();
  const editor = open(TEXT, state);
  const { view } = editor;
  view.dispatch({ changes: { from: TEXT.length, insert: "!" }, userEvent: "input.type" });
  view.dispatch({ effects: foldEffect.of({ from: 5, to: 12 }) });
  view.dispatch({ selection: { anchor: 0, head: 3 } });
  expect(changes()).toBeGreaterThanOrEqual(3);
  editor.dispose();
  return { state, parts };
}

test("an editor drawn again has its selection, its folds and its undo", () => {
  const { state } = used();
  const typed: string[] = [];
  const { view } = open(`${TEXT}!`, state, typed);
  expect(view.state.selection.main).toMatchObject({ anchor: 0, head: 3 });
  expect(folds(view)).toEqual([[5, 12]]);
  expect(typed).toEqual([]);
  expect(undo(view)).toBe(true);
  expect(view.state.doc.toString()).toBe(TEXT);
});

test("so it does when its text comes later, but for the undo of a text it did not have", () => {
  const { state } = used();
  const editor = open("", state);
  editor.setText(`${TEXT}!`);
  expect(editor.view.state.selection.main).toMatchObject({ anchor: 0, head: 3 });
  expect(folds(editor.view)).toEqual([[5, 12]]);
  // only the first text finds it: what another writer changes does not move the cursor back
  editor.view.dispatch({ selection: { anchor: 6 } });
  editor.setText(`${TEXT}!?`);
  expect(editor.view.state.selection.main.head).toBe(6);
});

test("typed in a file that is empty, the cursor stays as another writer's text comes", () => {
  const { state } = kept();
  open("", state).dispose();
  const editor = open("", state);
  editor.view.dispatch({ changes: { from: 0, insert: "hello" }, selection: { anchor: 5 } });
  editor.setText("hello\nfrom another");
  expect(editor.view.state.selection.main.head).toBe(5);
});

test("a text changed meanwhile keeps the cursor within it, and is not undone into another", () => {
  const { state } = used();
  const { view } = open("on", state);
  expect(view.state.selection.main).toMatchObject({ anchor: 0, head: 2 });
  expect(folds(view)).toEqual([]);
  expect(undo(view)).toBe(false);
  expect(view.state.doc.toString()).toBe("on");
});

test("a state of another shape is passed over", () => {
  const { parts } = used();
  const history = parts["editor-history"] as { text: string };
  for (const broken of [
    { ...parts, "editor-history": { text: history.text, json: { done: "?" } } },
    { editor: { text: 1 } },
    { editor: { text: "", ranges: [], main: 0, folds: [] } },
    { editor: { text: "", ranges: [[0, "x"]], main: 0, folds: [] } },
    { editor: null, "editor-history": 4 },
  ]) {
    const { view } = open(`${TEXT}!`, kept(broken).state);
    expect(view.state.doc.toString()).toBe(`${TEXT}!`);
  }
});
