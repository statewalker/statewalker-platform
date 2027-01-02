// A long text in parts that one request reads, and the words around a quote.

import { plain } from "@statewalker/fragment.sites/checked";

/** What one request reads of a document, in tokens, more or less. */
export const PART_TOKENS = 10_000;
/** What a part shows of what stands before it, in letters: the start of the document, and the end of
 * the part before. A table's header may stand there. */
const HEAD = 600;
const TAIL = 800;
/** What stands on each side of a quote, in letters, when it is asked about without its document: less
 * for each place when there are several, but never less than `LEAST`. */
const AROUND = 1000;
const LEAST = 200;
/** In more places than these, short words tell nothing of where they belong: all of the part is shown. */
const PLACES = 8;

export interface Part {
  text: string;
  /** What stands before it, for its meaning only: the start of the document, and what it follows. */
  head?: string;
  before?: string;
  /** Its number, from 1, and how many there are. */
  number: number;
  of: number;
}

/** About how many tokens a text has. Letters outside ASCII take more of them, and those of Chinese,
 * Japanese and Korean about one each. */
export function tokensOf(text: string): number {
  let tokens = 0;
  for (let i = 0; i < text.length; i++) tokens += weight(text.charCodeAt(i));
  return Math.ceil(tokens);
}
const weight = (code: number) => (code < 0x80 ? 0.25 : code < 0x2e80 ? 0.5 : 1);

/** Where a text may be cut, the best first. */
const CUTS = ["\f", "\n\n", "\n", ". ", " "];

/** `text` in parts of `most` tokens or less, about as long as each other, cut between its paragraphs
 * where it has some. */
export function partsOf(text: string, most = PART_TOKENS): Part[] {
  const count = Math.max(1, Math.ceil(tokensOf(text) / most));
  const share = tokensOf(text) / count;
  const cuts = [0];
  let seen = 0;
  for (let i = 0; i < text.length && cuts.length < count; i++) {
    seen += weight(text.charCodeAt(i));
    if (seen < share * cuts.length) continue;
    const from = cuts.at(-1) as number;
    cuts.push(cutBefore(text, from + Math.ceil((i - from) * 0.8), i + 1));
  }
  cuts.push(text.length);
  const parts = cuts.slice(1).flatMap((end, i) => {
    const start = cuts[i] as number;
    return text.slice(start, end).trim() ? [{ start, end }] : [];
  });
  return parts.map(({ start, end }, i) => ({
    text: text.slice(start, end),
    ...(i ? { before: text.slice(Math.max(0, start - TAIL), start) } : {}),
    ...(i && start > HEAD + TAIL ? { head: text.slice(0, HEAD) } : {}),
    number: i + 1,
    of: parts.length,
  }));
}

/** The best place to cut between `from` and `to`; never between the halves of one letter. */
function cutBefore(text: string, from: number, to: number): number {
  for (const mark of CUTS) {
    const at = text.lastIndexOf(mark, to - mark.length);
    if (at >= from) return at + mark.length;
  }
  return /[\uD800-\uDBFF]/.test(text[to - 1] ?? "") ? to - 1 : to;
}

/** The words of `quote` in `text` with what stands around them, at each place where they stand;
 * undefined when they can't be placed. */
export function around(text: string, quote: string): string | undefined {
  const words = plain(quote).match(/[\p{L}\p{N}]+/gu);
  if (!words) return undefined;
  const whole = new RegExp(
    `(?<![\\p{L}\\p{N}])${words.join("[^\\p{L}\\p{N}]+")}(?![\\p{L}\\p{N}])`,
    "giu",
  );
  let found = [...text.matchAll(whole)];
  if (!found.length) {
    // the quote begins or ends within a word
    const first = new RegExp(words.join("[^\\p{L}\\p{N}]+"), "iu").exec(text);
    if (!first) return undefined;
    found = [first];
  }
  if (found.length > PLACES) {
    // never a whole long document
    if (tokensOf(text) <= 1.5 * PART_TOKENS) return text;
    found = found.slice(0, PLACES);
  }
  const side = Math.max(LEAST, Math.floor(AROUND / found.length));
  const places: { start: number; end: number }[] = [];
  for (const {
    index,
    0: { length },
  } of found) {
    const [start, end] = [Math.max(0, index - side), index + length + side];
    const last = places.at(-1);
    if (last && start <= last.end) last.end = end;
    else places.push({ start, end });
  }
  return places.map(({ start, end }) => text.slice(start, end)).join("\n\n[…]\n\n");
}
