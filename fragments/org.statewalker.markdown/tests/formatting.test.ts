// @vitest-environment jsdom
// The Format menu: marks put around the selection, and taken off again.

import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { expect, test } from "vitest";
import { formatting } from "../src/client.js";

test("bold and link go around the selection; bold again takes it off", () => {
  const view = new EditorView({
    state: EditorState.create({ doc: "one two", selection: EditorSelection.single(4, 7) }),
  });
  const run = (id: string) =>
    formatting(() => view)
      .find((t) => t.id === id)
      ?.run();
  const selected = () =>
    view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to);
  run("bold");
  expect(view.state.doc.toString()).toBe("one **two**");
  expect(selected()).toBe("two");
  run("bold");
  expect(view.state.doc.toString()).toBe("one two");
  run("link");
  expect(view.state.doc.toString()).toBe("one [two](https://)");
  view.destroy();
});
