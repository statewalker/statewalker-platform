// The editor's breakpoints (./breakpoints.ts): a dot beside the line numbers, set and taken away
// by a click there or by F9, as in other development environments. They move with their lines as
// the text is typed.

import { type Extension, RangeSet, StateEffect, StateField } from "@codemirror/state";
import { EditorView, GutterMarker, gutter, keymap, ViewPlugin } from "@codemirror/view";
import { breakpointsOf, onBreakpoints, setBreakpoints } from "./breakpoints.js";

const replaced = StateEffect.define<readonly number[]>();

class Dot extends GutterMarker {
  override toDOM() {
    const dot = document.createElement("span");
    dot.className = "cm-breakpoint";
    return dot;
  }
}
const dot = new Dot();

const linesOf = (view: EditorView, marks: RangeSet<GutterMarker>) => {
  const lines: number[] = [];
  marks.between(0, view.state.doc.length, (from) => {
    lines.push(view.state.doc.lineAt(from).number);
  });
  return lines;
};

/** The breakpoints of the file `uri` in its editor. */
export function breakpointGutter(uri: string): Extension {
  const marks = StateField.define<RangeSet<GutterMarker>>({
    create: () => RangeSet.empty,
    update(value, tr) {
      let next = value.map(tr.changes);
      for (const effect of tr.effects)
        if (effect.is(replaced))
          next = RangeSet.of(
            [...new Set(effect.value)]
              .filter((n) => n <= tr.state.doc.lines)
              .map((n) => dot.range(tr.state.doc.line(n).from)),
            true,
          );
      return next;
    },
  });
  const toggle = (view: EditorView, pos: number) => {
    const { number } = view.state.doc.lineAt(pos);
    const lines = linesOf(view, view.state.field(marks));
    setBreakpoints(
      uri,
      lines.includes(number) ? lines.filter((n) => n !== number) : [...lines, number],
    );
  };
  return [
    marks,
    gutter({
      class: "cm-breakpoints",
      markers: (view) => view.state.field(marks),
      initialSpacer: () => dot,
      domEventHandlers: {
        mousedown: (view, line) => {
          toggle(view, line.from);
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
        if (!changed || changed === uri) show();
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
          const before = breakpointsOf(uri);
          if (before.length) setBreakpoints(uri, linesOf(view, update.state.field(marks)));
        },
        destroy() {
          gone = true;
          stop();
        },
      };
    }),
    keymap.of([
      {
        key: "F9",
        run: (view) => {
          toggle(view, view.state.selection.main.head);
          return true;
        },
      },
    ]),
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
