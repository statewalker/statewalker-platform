// Bars beside the lines of the code editor that differ from the file's base version (the last
// commit, where a version control keeps one): green for added lines, amber for changed ones, a red
// wedge where lines were removed, as in the known development environments. They follow what is
// typed; the base is asked for again (`askAgain`) once a commit may have moved it.

import {
  type Extension,
  type Range,
  RangeSet,
  StateEffect,
  StateField,
  Text,
} from "@codemirror/state";
import { EditorView, GutterMarker, gutter, ViewPlugin } from "@codemirror/view";
import { BaselineOf } from "./api.js";

/** The base version's text; undefined when the file has none. */
export type Baseline = () => Promise<string | undefined>;

/** The base version of `uri`, asked through a component's `context`. */
export const baselineOf =
  (context: { run(command: string, args?: unknown): Promise<unknown> }, uri: string): Baseline =>
  async () =>
    ((await context.run(BaselineOf.id, { uri })) as { text?: string } | undefined)?.text;

/** A longer text has no bars: comparing it on every key would be felt. */
const MAX_LINES = 20_000;
/** How long several calls to ask again are gathered (ms). */
const AGAIN_AFTER = 300;
/** Asks for the base version again. */
export const askAgain = StateEffect.define<null>();

type Diff = typeof import("@codemirror/merge").diff;
type Kind = "added" | "changed" | "removed" | "removed-end";

class Bar extends GutterMarker {
  constructor(readonly kind: Kind) {
    super();
    this.elementClass = `cm-change cm-change-${kind}`;
  }
  override eq(other: Bar) {
    return other.kind === this.kind;
  }
}
const BARS: Record<Kind, Bar> = {
  added: new Bar("added"),
  changed: new Bar("changed"),
  removed: new Bar("removed"),
  "removed-end": new Bar("removed-end"),
};

interface Compared {
  diff: Diff;
  base: Text;
  bars: RangeSet<GutterMarker>;
}

const setBase = StateEffect.define<{ diff: Diff; base: Text } | undefined>();

/** Two texts as strings with a character per line, the same for the same line: what differs
 * between these are the lines that differ. */
function lineByLine(...texts: Text[]): string[] {
  const codes = new Map<string, number>();
  return texts.map((text) => {
    const line = (l: string) => {
      const code = codes.get(l) ?? codes.size + 1;
      codes.set(l, code);
      return String.fromCharCode(code);
    };
    return Array.from(text.iterLines(), line).join("");
  });
}

function barsOf(diff: Diff, base: Text, doc: Text): RangeSet<GutterMarker> {
  const [a = "", b = ""] = lineByLine(base, doc);
  const bars: Range<GutterMarker>[] = [];
  for (const { fromA, toA, fromB, toB } of diff(a, b, { scanLimit: 500, timeout: 100 })) {
    for (let n = fromB; n < toB; n++)
      bars.push(BARS[fromA < toA ? "changed" : "added"].range(doc.line(n + 1).from));
    if (fromB < toB) continue;
    // lines removed: above the line that came up, or under the last one
    const under = fromB >= doc.lines;
    bars.push(
      BARS[under ? "removed-end" : "removed"].range(doc.line(under ? fromB : fromB + 1).from),
    );
  }
  return RangeSet.of(bars, true);
}

const compared = StateField.define<Compared | undefined>({
  create: () => undefined,
  update(value, tr) {
    let next: { diff: Diff; base: Text } | undefined = value;
    for (const e of tr.effects) if (e.is(setBase)) next = e.value;
    if (next === value && !tr.docChanged) return value;
    const { newDoc: doc } = tr;
    if (!next) return undefined;
    const long = Math.max(doc.lines, next.base.lines) > MAX_LINES;
    return { ...next, bars: long ? RangeSet.empty : barsOf(next.diff, next.base, doc) };
  },
});

const look = EditorView.baseTheme({
  ".cm-changes": { width: "4px" },
  ".cm-changes .cm-change": { position: "relative" },
  // (with the gutter's class: the cursor's line has a gutter background of its own)
  ".cm-changes .cm-change-added": { backgroundColor: "oklch(0.65 0.17 150)" },
  ".cm-changes .cm-change-changed": { backgroundColor: "oklch(0.72 0.15 75)" },
  ".cm-change-removed::after, .cm-change-removed-end::after": {
    content: '""',
    position: "absolute",
    insetInlineStart: "0",
    top: "-4px",
    border: "4px solid transparent",
    borderInlineStartColor: "var(--destructive)",
    borderInlineEndWidth: "0",
  },
  ".cm-change-removed-end::after": { top: "auto", bottom: "-4px" },
});

/** The bars of a text whose base version `baseline` gives. */
export function changeBars(baseline: Baseline): Extension {
  const asking = ViewPlugin.define((view) => {
    let known: string | undefined;
    let next: ReturnType<typeof setTimeout> | undefined;
    let gone = false;
    const ask = async () => {
      // without a base there are no bars; one that cannot be read now is asked for again later
      const text = await baseline().catch(() => known);
      if (gone || text === known) return;
      const merge = text === undefined ? undefined : await import("@codemirror/merge");
      if (gone) return;
      known = text;
      const base = text === undefined ? undefined : Text.of(text.split(/\r\n?|\n/));
      view.dispatch({ effects: setBase.of(merge && base && { diff: merge.diff, base }) });
    };
    void ask();
    return {
      update({ transactions }) {
        if (next || !transactions.some((tr) => tr.effects.some((e) => e.is(askAgain)))) return;
        next = setTimeout(() => {
          next = undefined;
          void ask();
        }, AGAIN_AFTER);
      },
      destroy() {
        gone = true;
        clearTimeout(next);
      },
    };
  });
  return [
    compared,
    asking,
    look,
    gutter({
      class: "cm-changes",
      markers: (view) => view.state.field(compared)?.bars ?? RangeSet.empty,
    }),
  ];
}
