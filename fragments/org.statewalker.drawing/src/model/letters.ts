// The widths of letters without a screen: recorded once in a browser (scripts/record-letters.ts),
// kept in the package, and the same on every server. pretext breaks the lines with them.

import { layoutWithLines, prepareWithSegments } from "@chenglou/pretext";
import recorded from "./letters.json" with { type: "json" };

/** Of one weight of the font, in thousandths of its size: each letter's width, and what two next to
 * each other are wider or narrower: by the first, then by how much. */
interface Recorded {
  widths: Record<string, number>;
  pairs: Record<string, Record<string, string>>;
}
interface Letters {
  widths: Map<string, number>;
  pairs: Map<string, number>;
}
export type Weight = 400 | 600;
/** The weights there are: any other is drawn as the nearest. */
export const weightOf = (weight = 400): Weight => (weight >= 500 ? 600 : 400);
export const FAMILY = "Geist";

const letters = new Map<Weight, Letters>();
function lettersOf(weight: Weight): Letters {
  let its = letters.get(weight);
  if (!its) {
    const { widths, pairs } = (recorded as unknown as Record<Weight, Recorded>)[weight];
    its = { widths: new Map(Object.entries(widths)), pairs: new Map() };
    for (const [first, by] of Object.entries(pairs))
      for (const [more, seconds] of Object.entries(by))
        for (const second of seconds) its.pairs.set(first + second, Number(more));
    letters.set(weight, its);
  }
  return its;
}

/** What a letter takes that is not recorded: Chinese, Japanese and Korean ones and pictures are as
 * wide as they are high. */
const unrecorded = (letter: string) =>
  /\p{M}/u.test(letter) ? 0 : (letter.codePointAt(0) as number) >= 0x2e80 ? 1000 : 600;

/** How wide `text` is on one line. */
export function widthOf(text: string, size: number, weight: Weight): number {
  const { widths, pairs } = lettersOf(weight);
  let sum = 0;
  let last = "";
  for (const letter of text) {
    sum += (widths.get(letter) ?? unrecorded(letter)) + (pairs.get(last + letter) ?? 0);
    last = letter;
  }
  return (sum * size) / 1000;
}

/** What pretext asks a browser for. */
class Pen {
  font = "";
  measureText(text: string) {
    const weight = weightOf(Number.parseInt(this.font, 10));
    return { width: widthOf(text, Number(/([\d.]+)px/.exec(this.font)?.[1] ?? 16), weight) };
  }
}
class Canvas {
  getContext() {
    return new Pen();
  }
}

/** Runs `work` with our widths where nothing measures texts. It is taken away again at once: other
 * code in the same Worker must not think that it can draw. */
function measuring<T>(work: () => T): T {
  const all = globalThis as { OffscreenCanvas?: unknown };
  if ("OffscreenCanvas" in all) return work();
  all.OffscreenCanvas = Canvas;
  try {
    return work();
  } finally {
    delete all.OffscreenCanvas;
  }
}

/** The lines of `text` in a column `width` wide. */
export function linesOf(text: string, size: number, weight: Weight, width: number): string[] {
  return measuring(() => {
    const font = `${weight} ${size}px ${FAMILY}`;
    const prepared = prepareWithSegments(text || " ", font, { whiteSpace: "pre-wrap" });
    return layoutWithLines(prepared, width, size).lines.map((line) => line.text);
  });
}
