// What a code editor keeps of its view (`InstanceContext.state`): the selection, the first line in
// sight, what is folded and what can be undone. The text is not kept here: it is the view's draft field, or the file's. So a
// state comes back to a text that may have changed since: the selection then goes as near as it can,
// and the folds and the undo history, which are of that very text, are dropped. A state never
// changes the text, nor stops an editor from starting.

import { historyField } from "@codemirror/commands";
import { foldEffect, foldedRanges, unfoldEffect } from "@codemirror/language";
import { EditorSelection, EditorState, type Extension, type StateEffect } from "@codemirror/state";
import { EditorView, type ViewUpdate } from "@codemirror/view";
import type { InstanceState } from "@statewalker/core.sdk/client";

/** The parts of the view's state: the history apart, as it is the long one, which the page leaves
 * out first where there is no room. */
const CURSOR = "editor";
const HISTORY = "editor-history";

/** Enough to tell whether a text is the same: its length and its FNV-1a hash. */
export function signatureOf(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++)
    hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return `${text.length}-${hash.toString(36)}`;
}

interface Cursor {
  text: string;
  /** The ranges, each its anchor and head, and which is the main one. */
  ranges: [anchor: number, head: number][];
  main: number;
  folds: [from: number, to: number][];
  /** Where the first line in sight starts, and how much of it is above (px): the same text there on
   * a narrower page, where lines wrap elsewhere. */
  top?: [at: number, above: number];
}

const isPairs = (v: unknown): v is [number, number][] =>
  Array.isArray(v) &&
  v.every((p) => Array.isArray(p) && p.length === 2 && p.every((n) => Number.isInteger(n)));

function cursorIn(state: InstanceState): Cursor | undefined {
  const kept = state.get(CURSOR) as Partial<Cursor> | undefined;
  if (typeof kept?.text !== "string" || !isPairs(kept.ranges) || !isPairs(kept.folds))
    return undefined;
  const main = Number(kept.main);
  if (!kept.ranges[main]) return undefined;
  const top = isPairs([kept.top]) ? kept.top : undefined;
  return { text: kept.text, ranges: kept.ranges, main, folds: kept.folds, ...(top && { top }) };
}

const selectionIn = ({ ranges, main }: Cursor, length: number) => {
  const at = (n: number) => Math.min(Math.max(0, n), length);
  return EditorSelection.create(
    ranges.map(([anchor, head]) => EditorSelection.range(at(anchor), at(head))),
    main,
  );
};

const foldsIn = ({ folds }: Cursor, length: number): StateEffect<unknown>[] =>
  folds.flatMap(([from, to]) =>
    from >= 0 && from < to && to <= length ? [foldEffect.of({ from, to })] : [],
  );

/** What scrolls to where it was; nothing at the start. */
const topIn = ({ top }: Cursor, length: number): StateEffect<unknown>[] =>
  top?.some((n) => n > 0)
    ? [
        EditorView.scrollIntoView(Math.min(top[0], length), {
          y: "start",
          yMargin: -top[1],
        }),
      ]
    : [];

/** The state an editor of `text` starts in: as `kept` says, with the effects that fold it and scroll it again;
 * `pending` when the text is not there yet, to ask `cursorFor` once it is. */
export function startState(
  text: string,
  extensions: Extension,
  kept: InstanceState | undefined,
): { state: EditorState; effects: StateEffect<unknown>[]; pending: boolean } {
  const plain = EditorState.create({ doc: text, extensions });
  const cursor = kept && cursorIn(kept);
  if (!cursor) return { state: plain, effects: [], pending: false };
  if (!plain.doc.length) return { state: plain, effects: [], pending: true };
  const doc = plain.doc.toString();
  const same = signatureOf(doc) === cursor.text;
  const selection = selectionIn(cursor, doc.length);
  const history = kept.get(HISTORY) as { text?: unknown; json?: unknown } | undefined;
  if (same && history?.text === cursor.text)
    try {
      const json = { doc, selection: selection.toJSON(), history: history.json };
      return {
        state: EditorState.fromJSON(json, { extensions }, { history: historyField }),
        effects: [...foldsIn(cursor, doc.length), ...topIn(cursor, doc.length)],
        pending: false,
      };
    } catch {
      // another version's history: without it
    }
  return {
    state: plain.update({ selection }).state,
    effects: [...(same ? foldsIn(cursor, doc.length) : []), ...topIn(cursor, doc.length)],
    pending: false,
  };
}

/** What puts the selection, the folds and the scroll back in a text that came after the editor started. */
export function cursorFor(state: EditorState, kept: InstanceState) {
  const cursor = cursorIn(kept);
  if (!cursor) return undefined;
  const { length } = state.doc;
  const same = signatureOf(state.doc.toString()) === cursor.text;
  return {
    selection: selectionIn(cursor, length),
    effects: [...(same ? foldsIn(cursor, length) : []), ...topIn(cursor, length)],
  };
}

/** Keeps the state of `view` from now on; the function returned stops, before the view is
 * destroyed. */
export function keepState(view: EditorView, kept: InstanceState): () => void {
  // one reading of the text for both parts
  let read: { doc: EditorState["doc"]; text: string } | undefined;
  const signature = () => {
    const { doc } = view.state;
    if (read?.doc !== doc) read = { doc, text: signatureOf(doc.toString()) };
    return read.text;
  };
  // read as it scrolls: out of the document, or hidden, the editor is at its start
  let top = cursorIn(kept)?.top;
  const scroller = view.scrollDOM;
  const scrolled = () => {
    if (!scroller.clientHeight) return;
    const above = scroller.scrollTop - view.documentPadding.top;
    const line = view.lineBlockAtHeight(Math.max(0, above));
    const now = Math.max(0, Math.round(above - line.top));
    // put back where it was, to a pixel or two: it stays the same place
    if (top?.[0] === line.from && Math.abs(top[1] - now) <= 2) return;
    top = [line.from, now];
    kept.changed();
  };
  scroller.addEventListener("scroll", scrolled, { passive: true });
  // the page puts it back only when its panel is moved: drawn anew, it does it itself
  scroller.dataset.keepsScroll = "";
  const offs = [
    () => scroller.removeEventListener("scroll", scrolled),
    kept.keep(CURSOR, (): Cursor => {
      const { selection } = view.state;
      const folds: [number, number][] = [];
      foldedRanges(view.state).between(0, view.state.doc.length, (from, to) => {
        folds.push([from, to]);
      });
      return {
        text: signature(),
        ranges: selection.ranges.map((r) => [r.anchor, r.head]),
        main: selection.mainIndex,
        folds,
        ...(top && { top }),
      };
    }),
    kept.keep(HISTORY, () => {
      const { history } = view.state.toJSON({ history: historyField });
      return history ? { text: signature(), json: history } : undefined;
    }),
  ];
  return () => {
    for (const off of offs) off();
  };
}

/** Whether an update changes what is kept. */
export const changesState = (update: ViewUpdate): boolean =>
  update.docChanged ||
  update.selectionSet ||
  update.transactions.some((tr) => tr.effects.some((e) => e.is(foldEffect) || e.is(unfoldEffect)));
