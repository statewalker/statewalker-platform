// @vitest-environment jsdom
// The Format menu: marks put around the selection, and taken off again.

import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import { expect, test } from "vitest";
import { formatting, formattingKeys } from "../src/formatting.js";

test("bold and link go around the selection; bold again takes it off", () => {
  const view = new EditorView({
    state: EditorState.create({ doc: "one two", selection: EditorSelection.single(4, 7) }),
  });
  const run = (id: string) =>
    formatting(() => view)
      .find((t) => t.id === id)
      ?.run?.();
  const selected = () =>
    view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to);
  run("bold");
  expect(view.state.doc.toString()).toBe("one **two**");
  expect(selected()).toBe("two");
  run("bold");
  expect(view.state.doc.toString()).toBe("one two");
  run("link");
  expect(view.state.doc.toString()).toBe("one [two]()");
  // the address is typed, or chosen, there
  expect(view.state.selection.main.head).toBe("one [two](".length);
  view.destroy();
});

/** The text after `ids` were run on `doc`, all of it selected, or the cursor put at `at`. */
function after(doc: string, ids: string[], at?: number) {
  const selection =
    at === undefined ? EditorSelection.single(0, doc.length) : EditorSelection.single(at);
  const view = new EditorView({ state: EditorState.create({ doc, selection }) });
  for (const id of ids)
    formatting(() => view)
      .find((t) => t.id === id)
      ?.run?.();
  const { head } = view.state.selection.main;
  const text = view.state.doc.toString();
  view.destroy();
  return { text, head };
}

test("a line has one mark: a heading, a list or a task, taken off by the same one", () => {
  const is = (doc: string, ...ids: string[]) => after(doc, ids).text;
  expect(is("one", "heading-2")).toBe("## one");
  expect(is("## one", "heading-3")).toBe("### one");
  expect(is("## one", "heading-2")).toBe("one");
  expect(is("one\n\ntwo", "numbered-list")).toBe("1. one\n\n2. two");
  expect(is("1. one\n2. two", "bulleted-list")).toBe("- one\n- two");
  expect(is("- one", "task-list")).toBe("- [ ] one");
  expect(is("- [x] one", "bulleted-list")).toBe("- one");
  expect(is("  - one", "bulleted-list")).toBe("  one");
  // a quote goes around what the line is
  expect(is("- one\n- two", "quote")).toBe("> - one\n> - two");
  expect(is("- one", "quote", "quote")).toBe("- one");
  expect(after("", ["bulleted-list"], 0)).toEqual({ text: "- ", head: 2 });
});

test("a block goes under the line of the cursor, with empty lines around it", () => {
  const cell = after("one\ntwo", ["cell"], 1);
  expect(cell.text).toBe("one\n\n```js cell\n\n```\n\ntwo");
  expect(cell.text.slice(0, cell.head)).toBe("one\n\n```js cell\n");
  expect(after("", ["code-block"], 0).text).toBe("```\n\n```");
  expect(after("one", ["table"], 3).text).toBe("one\n\n|  |  |\n| --- | --- |\n|  |  |\n|  |  |");
  expect(after("one\n\ntwo", ["rule"], 0).text).toContain("one\n\n---\n");
});

test("the keys the menu shows are the editor's", () => {
  const view = new EditorView({
    state: EditorState.create({ doc: "one", extensions: [formattingKeys] }),
  });
  const press = (key: string, more: object) =>
    runScopeHandlers(view, new KeyboardEvent("keydown", { key, ctrlKey: true, ...more }), "editor");
  expect(press("2", { altKey: true, code: "Digit2", keyCode: 50 })).toBe(true);
  expect(view.state.doc.toString()).toBe("## one");
  view.destroy();
});

test("a whole line selected is that line only; what is typed next goes after the mark", () => {
  const typed = (doc: string, id: string, from: number, to = from) => {
    const view = new EditorView({
      state: EditorState.create({ doc, selection: EditorSelection.single(from, to) }),
    });
    formatting(() => view)
      .find((t) => t.id === id)
      ?.run?.();
    const formatted = view.state.doc.toString();
    view.dispatch(view.state.replaceSelection("x"));
    const text = view.state.doc.toString();
    view.destroy();
    return { formatted, text };
  };
  // Shift+Down selects up to the next line's start
  expect(typed("one\ntwo\nthree", "heading-2", 0, 4).formatted).toBe("## one\ntwo\nthree");
  expect(typed("one\ntwo\nthree", "bulleted-list", 0, 5).formatted).toBe("- one\n- two\nthree");
  expect(typed("one", "heading-2", 0).text).toBe("## xone");
  expect(typed("one", "quote", 0).text).toBe("> xone");
  expect(typed("one", "heading-2", 2).text).toBe("## onxe");
  expect(typed("", "bulleted-list", 0).text).toBe("- x");
});
