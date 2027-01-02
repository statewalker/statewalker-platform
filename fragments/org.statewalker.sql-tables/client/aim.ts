// What Run and Ctrl+Enter run: the selected text, the query the cursor is in, or every query when the
// editor has neither. The query at the cursor is marked, where there are others beside it. Duck-UI's
// editor is the model (https://github.com/caioricciuti/duck-ui, MIT).

import type { EditorState, Extension, Text } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { type Statement, statementAt, statementsOf } from "../src/statements.js";

export interface Aim {
  of: "selection" | "cursor" | "all";
  statements: readonly Statement[];
}

/** The statements of a text, parted once for each text the editor holds. */
const parted = new WeakMap<Text, readonly Statement[]>();
function allOf({ doc }: EditorState): readonly Statement[] {
  const known = parted.get(doc);
  if (known) return known;
  const all = statementsOf(doc.toString());
  parted.set(doc, all);
  return all;
}

const atCursor = (state: EditorState) => statementAt(allOf(state), state.selection.main.head);

/** What is to be run; the query at the cursor only when the cursor `counts`. */
export function aimOf(state: EditorState, counts: boolean): Aim {
  const { from, to, empty } = state.selection.main;
  if (!empty) {
    const before = state.doc.lineAt(from).number - 1;
    return {
      of: "selection",
      statements: statementsOf(state.sliceDoc(from, to)).map((s) => ({
        ...s,
        line: s.line + before,
      })),
    };
  }
  if (!counts) return { of: "all", statements: allOf(state) };
  const one = atCursor(state);
  return { of: "cursor", statements: one ? [one] : [] };
}

const line = Decoration.line({ class: "cm-sql-aim" });
const inline = Decoration.mark({ class: "cm-sql-aim-part" });

function marks(view: EditorView): DecorationSet {
  const { state } = view;
  const all = allOf(state);
  const one = atCursor(state);
  if (!view.hasFocus || !state.selection.main.empty || all.length < 2 || !one)
    return Decoration.none;
  const first = state.doc.lineAt(one.from);
  const last = state.doc.lineAt(one.to);
  // where another stands on the same line, a bar beside the line would not say which one it is
  if (all.some((s) => s !== one && s.to > first.from && s.from < last.to))
    return Decoration.set([inline.range(one.from, one.to)]);
  const lines = [];
  for (let n = first.number; n <= last.number; n++) lines.push(line.range(state.doc.line(n).from));
  return Decoration.set(lines);
}

/** Marks the query at the cursor, and tells what Run is to run whenever that changes. */
export function aims(changed: (aim: Aim) => void): Extension {
  return [
    ViewPlugin.fromClass(
      class {
        decorations: DecorationSet;
        constructor(view: EditorView) {
          this.decorations = marks(view);
        }
        update({ docChanged, selectionSet, focusChanged, view }: ViewUpdate) {
          if (!docChanged && !selectionSet && !focusChanged) return;
          this.decorations = marks(view);
          changed(aimOf(view.state, view.hasFocus));
        }
      },
      { decorations: (plugin) => plugin.decorations },
    ),
    EditorView.baseTheme({
      ".cm-line.cm-sql-aim": { boxShadow: "inset 2px 0 0 var(--primary)" },
      ".cm-sql-aim-part": {
        backgroundColor: "color-mix(in oklab, var(--primary) 12%, transparent)",
        borderRadius: "2px",
      },
    }),
  ];
}
