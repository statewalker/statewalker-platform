// The editor's breakpoints (./breakpoints.ts): a dot beside the line numbers, set and taken away
// by a click there, or at the cursor by the editor's own act (`toggleBreakpointAt`). They move with their lines as
// the text is typed; of the editors that show one text, the one typed in keeps where they are.

import {
  type EditorState,
  type Extension,
  MapMode,
  RangeSet,
  StateEffect,
  StateField,
  Transaction,
} from "@codemirror/state";
import { EditorView, GutterMarker, gutter, ViewPlugin } from "@codemirror/view";
import { breakpointsOf, onBreakpoints, setBreakpoints, toggleBreakpoint } from "./breakpoints.js";

const replaced = StateEffect.define<readonly number[]>();

class Dot extends GutterMarker {
  // it stays with the line's text: a line put before it, or the one before joined to it
  override startSide = 1;
  override endSide = 1;
  override mapMode = MapMode.Simple;
  override toDOM() {
    const dot = document.createElement("span");
    dot.className = "cm-breakpoint";
    return dot;
  }
}
const dot = new Dot();

const linesOf = (state: EditorState, marks: RangeSet<GutterMarker>) => {
  const lines: number[] = [];
  marks.between(0, state.doc.length, (from) => {
    lines.push(state.doc.lineAt(from).number);
  });
  return lines;
};

/** The marks of `lines`, each at its line's start. */
const atLines = (state: EditorState, lines: readonly number[]): RangeSet<GutterMarker> =>
  RangeSet.of(
    [...new Set(lines)].map((n) => dot.range(state.doc.line(n).from)),
    true,
  );

/** The breakpoints of the file `uri` in its editor. */
export function breakpointGutter(uri: string): Extension {
  const marks = StateField.define<RangeSet<GutterMarker>>({
    create: () => RangeSet.empty,
    update(value, tr) {
      let next = value.map(tr.changes);
      // back at their lines' starts, where alone a gutter draws them: a text put there (an
      // indent) moved them after it
      if (tr.docChanged && next.size) next = atLines(tr.state, linesOf(tr.state, next));
      for (const effect of tr.effects)
        if (effect.is(replaced))
          next = atLines(
            tr.state,
            effect.value.filter((n) => n <= tr.state.doc.lines),
          );
      return next;
    },
  });
  return [
    marks,
    gutter({
      class: "cm-breakpoints",
      markers: (view) => view.state.field(marks),
      initialSpacer: () => dot,
      domEventHandlers: {
        mousedown: (view, line) => {
          toggleBreakpoint(uri, view.state.doc.lineAt(line.from).number);
          return true;
        },
      },
    }),
    ViewPlugin.define((view) => {
      let gone = false;
      // the text may come after the editor: its lines are marked then
      const show = () =>
        queueMicrotask(() => {
          if (!gone) view.dispatch({ effects: replaced.of(breakpointsOf(uri)) });
        });
      show();
      const stop = onBreakpoints((changed) => {
        if (changed && changed !== uri) return;
        // as many as here: they moved with a text typed in another editor, which comes here by
        // itself and moves these; else one was set or taken away
        if (breakpointsOf(uri).length !== linesOf(view.state, view.state.field(marks)).length)
          show();
      });
      let empty = !view.state.doc.length;
      return {
        update(update) {
          if (!update.docChanged) return;
          if (empty) {
            empty = !update.state.doc.length;
            show();
            return;
          }
          const kept = breakpointsOf(uri);
          if (!kept.length) return;
          // a text from elsewhere: another editor of it here has moved them already, unless
          // they are still where this one had them
          const typed = update.transactions.some(
            (tr) => tr.docChanged && !tr.annotation(Transaction.remote),
          );
          const before = linesOf(update.startState, update.startState.field(marks));
          if (typed || before.join() === kept.join())
            setBreakpoints(uri, linesOf(update.state, update.state.field(marks)));
        },
        destroy() {
          gone = true;
          stop();
        },
      };
    }),
    EditorView.theme({
      ".cm-breakpoints": { width: "16px", cursor: "pointer" },
      ".cm-breakpoints .cm-gutterElement": {
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      },
      ".cm-breakpoints .cm-gutterElement:hover::before": {
        content: '""',
        width: "9px",
        height: "9px",
        borderRadius: "50%",
        backgroundColor: "var(--destructive)",
        opacity: "0.35",
      },
      ".cm-breakpoints .cm-gutterElement:has(.cm-breakpoint)::before": { display: "none" },
      ".cm-breakpoint": {
        width: "9px",
        height: "9px",
        borderRadius: "50%",
        backgroundColor: "var(--destructive)",
      },
    }),
  ];
}

/** Puts a breakpoint at the cursor's line in the editor of `uri`, or takes it away. */
export const toggleBreakpointAt = (view: EditorView, uri: string): void =>
  toggleBreakpoint(uri, view.state.doc.lineAt(view.state.selection.main.head).number);
