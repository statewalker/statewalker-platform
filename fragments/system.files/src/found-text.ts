// The text a search found, marked in a CodeMirror editor: decorations over the lines of the place it
// opens at, which are no part of the text nor of what can be undone, and go as the reader moves on.

import {
  type EditorState,
  type Extension,
  StateEffect,
  StateField,
  Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin } from "@codemirror/view";
import {
  type DocumentPlace,
  foundIn,
  nearestFound,
  untilMovedOn,
} from "@statewalker/core.sdk/client";

const setMarks = StateEffect.define<DecorationSet>();
const match = Decoration.mark({ class: "cm-found" });
const shown = Decoration.mark({ class: "cm-found cm-found-nearest" });

const marks = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(now, tr) {
    for (const effect of tr.effects) if (effect.is(setMarks)) return effect.value;
    if (!tr.docChanged || !now.size) return now;
    // what someone else writes leaves them; typing is moving on
    return tr.annotation(Transaction.remote) ? now.map(tr.changes) : Decoration.none;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const moving = ViewPlugin.define((view) => {
  let stop: (() => void) | undefined;
  return {
    update({ state }) {
      const some = state.field(marks).size > 0;
      if (some && !stop)
        stop = untilMovedOn(view.dom, () => {
          stop = undefined;
          view.dispatch({ effects: setMarks.of(Decoration.none) });
        });
      else if (!some) {
        stop?.();
        stop = undefined;
      }
    },
    destroy: () => stop?.(),
  };
});

/** Marks what was found, once `showPlace` says where. */
export const foundMarks: Extension = [
  marks,
  moving,
  EditorView.baseTheme({
    ".cm-found": { backgroundColor: "var(--sw-found)", borderRadius: "2px" },
    ".cm-found-nearest": { backgroundColor: "var(--sw-found-nearest)" },
  }),
];

/** Goes to `place`: to its lines, or anywhere in the text for what was found at no line; what was
 * found there is marked, and the match the reader was shown in sight. */
export function showPlace(state: EditorState, place: DocumentPlace): TransactionSpec {
  const { doc } = state;
  const { startLine = 1, endLine = place.startLine ?? doc.lines, found } = place;
  const first = doc.line(Math.min(Math.max(1, startLine), doc.lines));
  const last = doc.line(Math.min(Math.max(first.number, endLine), doc.lines));
  const text = doc.sliceString(first.from, last.to);
  const matches = found ? foundIn(text, found) : [];
  const nearest = nearestFound(text, matches, found?.near);
  const at = first.from + (matches[nearest]?.from ?? 0);
  return {
    selection: { anchor: at },
    effects: [
      setMarks.of(
        Decoration.set(
          matches.map(({ from, to }, i) =>
            (i === nearest ? shown : match).range(first.from + from, first.from + to),
          ),
        ),
      ),
      EditorView.scrollIntoView(at, at > first.to ? { y: "center" } : { y: "start", yMargin: 24 }),
    ],
  };
}
