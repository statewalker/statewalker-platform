// Tab in a text that takes Tab for itself (it indents). Whoever walks through the page with Tab comes
// through the text too, and must not change it: until they type, move in it or click, Tab goes on to
// what comes next. Later, Escape and then Tab leaves the text (CodeMirror's own way).

import type { Extension } from "@codemirror/state";
import { EditorView, ViewPlugin } from "@codemirror/view";

/** Whether the last key or click of the page was Tab. */
let tabbed = false;
let heard: Document | undefined;
function listen(page: Document) {
  if (heard === page) return;
  heard = page;
  page.addEventListener("keydown", (e) => (tabbed = e.key === "Tab"), true);
  page.addEventListener("pointerdown", () => (tabbed = false), true);
}

export const tabWalk: Extension = [
  ViewPlugin.define((view) => {
    listen(view.dom.ownerDocument);
    return {};
  }),
  EditorView.domEventHandlers({
    focus(_, view) {
      if (tabbed) view.setTabFocusMode(true);
    },
  }),
  EditorView.updateListener.of(({ view, transactions }) => {
    if (transactions.some((t) => t.isUserEvent("input") || t.isUserEvent("select")))
      view.setTabFocusMode(false);
  }),
];
