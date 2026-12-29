// @vitest-environment jsdom
// The breakpoints of the files, kept in the browser, and their gutter in an editor: they follow
// their lines as the text is typed, and what another editor of the file sets.

import { Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, expect, test, vi } from "vitest";
import { breakpointGutter, toggleBreakpointAt } from "../src/breakpoint-gutter.js";
import {
  breakpoints,
  breakpointsOf,
  onBreakpoints,
  setBreakpoints,
  toggleBreakpoint,
} from "../src/breakpoints.js";

const A = "resource://w/a.ts";
const B = "resource://w/b.ts";

afterEach(() => localStorage.clear());

test("set, toggled and told, by file; none leaves nothing", () => {
  const told: string[] = [];
  const stop = onBreakpoints((uri) => told.push(uri));
  toggleBreakpoint(A, 3);
  toggleBreakpoint(A, 1);
  setBreakpoints(B, [2, 2]);
  setBreakpoints(B, [2]); // as it is: not told
  expect(breakpoints()).toEqual({ [A]: [1, 3], [B]: [2] });
  toggleBreakpoint(B, 2);
  expect(breakpoints()).toEqual({ [A]: [1, 3] });
  expect(told).toEqual([A, A, B, B]);
  stop();
  toggleBreakpoint(A, 1);
  expect(told).toHaveLength(4);
});

test("what is kept and does not hold is none", () => {
  localStorage.setItem("sw-breakpoints:", `{"${A}":[1,"x",-2],"${B}":7}`);
  expect(breakpoints()).toEqual({ [A]: [1] });
  localStorage.setItem("sw-breakpoints:", "{");
  expect(breakpoints()).toEqual({});
});

test("in an editor: drawn, moved with their lines, and set from elsewhere", async () => {
  setBreakpoints(A, [2]);
  const view = new EditorView({
    parent: document.body,
    doc: "one\ntwo\nthree",
    extensions: [breakpointGutter(A)],
  });
  const dots = () => view.dom.querySelectorAll(".cm-gutterElement .cm-breakpoint").length;
  // one more is the gutter's spacer
  await vi.waitFor(() => expect(dots()).toBe(2));
  view.dispatch({ changes: { from: 0, insert: "zero\n" } });
  expect(breakpointsOf(A)).toEqual([3]);
  setBreakpoints(A, [1, 3]);
  await vi.waitFor(() => expect(dots()).toBe(3));
  view.dispatch({ selection: { anchor: 0 } });
  toggleBreakpointAt(view, A);
  expect(breakpointsOf(A)).toEqual([3]);
  view.destroy();
});

test("in two editors of one text: they move once, and stay with their line in both", async () => {
  setBreakpoints(A, [2]);
  const editor = () =>
    new EditorView({
      parent: document.body,
      doc: "one\ntwo\nthree",
      extensions: [breakpointGutter(A)],
    });
  const [one, other] = [editor(), editor()];
  const heard = () => new Promise((r) => setTimeout(r, 10));
  const changes = { from: 0, insert: "zero\n" };
  const annotations = Transaction.remote.of(true);
  await heard();
  // typed in one: the other hears of the breakpoints, then of the text
  one.dispatch({ changes });
  expect(breakpointsOf(A)).toEqual([3]);
  await heard();
  other.dispatch({ changes, annotations });
  expect(breakpointsOf(A)).toEqual([3]);
  // and the other way: typed twice before the text comes, which it does in two parts
  other.dispatch({ changes });
  other.dispatch({ changes });
  expect(breakpointsOf(A)).toEqual([5]);
  await heard();
  one.dispatch({ changes, annotations });
  one.dispatch({ changes, annotations });
  expect(breakpointsOf(A)).toEqual([5]);
  // a text from elsewhere in both (another member's typing) moves them too, once
  for (const view of [one, other]) view.dispatch({ changes, annotations });
  expect(breakpointsOf(A)).toEqual([6]);
  // one more is seen in both, and moves with the others
  toggleBreakpoint(A, 1);
  await heard();
  one.dispatch({ changes });
  expect(breakpointsOf(A)).toEqual([2, 7]);
  // a line put right before its text, and that line joined to the one before again
  const start = one.state.doc.line(7).from;
  one.dispatch({ changes: { from: start, insert: "\n" } });
  expect(breakpointsOf(A)).toEqual([2, 8]);
  one.dispatch({ changes: { from: start - 1, to: start } });
  expect(breakpointsOf(A)).toEqual([2, 7]);
  one.destroy();
  other.destroy();
});

test("its dot stays drawn as its line is indented, typed in and joined to another", async () => {
  setBreakpoints(A, [2]);
  const view = new EditorView({
    parent: document.body,
    doc: "one\ntwo\nthree",
    extensions: [breakpointGutter(A)],
  });
  // one more is the gutter's spacer
  const dots = () => view.dom.querySelectorAll(".cm-gutterElement .cm-breakpoint").length - 1;
  await vi.waitFor(() => expect(dots()).toBe(1));
  const start = () => view.state.doc.line(2).from;
  view.dispatch({ changes: { from: start(), insert: "  " } });
  expect([dots(), breakpointsOf(A)]).toEqual([1, [2]]);
  view.dispatch({ changes: { from: start() + 2, insert: "x" } });
  expect([dots(), breakpointsOf(A)]).toEqual([1, [2]]);
  view.dispatch({ changes: { from: start() - 1, to: start() } });
  expect([dots(), breakpointsOf(A)]).toEqual([1, [1]]);
  view.destroy();
});
