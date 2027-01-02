// A translation kept up to date. When one is written, a fingerprint of each of its pieces is kept, so
// that later it is known which ones a person corrected, and which of the original's have changed.

import { type Piece, partsOf, type Taken, wrongIn } from "./marks.js";

/** What is kept of a translation that was written. */
export interface Made {
  /** The translation's file. */
  uri: string;
  /** The original. */
  source: string;
  to: string;
  from?: string;
  use: "fast" | "strong";
  terms?: string;
  /** All of the file but its words. */
  frame: string;
  /** Written anew beside itself, because a person had changed this one: that is the translation now. */
  next?: string;
  /** Of each piece of the original, and of its translation ("", what a person wrote there), and by what
   * it was asked: its words and its terms. */
  pieces: [original: string, translation: string, asked: string][];
}

const hex = (bytes: ArrayBuffer) =>
  [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
export const fingerprint = async (its: Uint8Array | string) =>
  hex(
    await crypto.subtle.digest(
      "SHA-256",
      (typeof its === "string" ? new TextEncoder().encode(its) : its) as Uint8Array<ArrayBuffer>,
    ),
  );
export const short = async (its: string) => (await fingerprint(its)).slice(0, 16);

/** Of a piece with what its marks stand for: an address is a part of it. */
export const printsOf = (pieces: readonly Piece[]) =>
  Promise.all(pieces.map(({ text, is = [] }) => short(JSON.stringify([text, is]))));
/** All of a document but the words of its pieces. */
export const frameOf = (taken: Taken) =>
  fingerprint((taken.steady ?? taken.write)(taken.pieces.map(() => "x")));
/** Whether all but its words is as `frame` tells. One kept before a document could be written in a
 * steady way is that of its bytes. */
const framed = async (taken: Taken, frame: string) =>
  (await frameOf(taken)) === frame ||
  (!!taken.steady && (await fingerprint(taken.write(taken.pieces.map(() => "x")))) === frame);

/** Which place of `b` each place of `a` has become: the same, or changed between two that are the
 * same. Absent: nobody can tell. */
export function aligned(a: readonly string[], b: readonly string[]) {
  const pairs = new Map<number, number>();
  const once = (its: readonly string[]) => {
    const at = new Map<string, number>();
    its.forEach((one, i) => {
      at.set(one, at.has(one) ? -1 : i);
    });
    return at;
  };
  // those that are in both once, in the longest row that has one order in both
  const inB = once(b);
  const rows: { i: number; j: number; before: number }[] = [];
  const ends: number[] = [];
  for (const [one, i] of once(a)) {
    const j = inB.get(one) ?? -1;
    if (i < 0 || j < 0) continue;
    let low = 0;
    for (let high = ends.length; low < high; ) {
      const middle = (low + high) >> 1;
      if ((rows[ends[middle] as number] as { j: number }).j < j) low = middle + 1;
      else high = middle;
    }
    ends[low] = rows.push({ i, j, before: low ? (ends[low - 1] as number) : -1 }) - 1;
  }
  const anchors: [number, number][] = [[a.length, b.length]];
  for (let n = ends.at(-1) ?? -1; n >= 0; ) {
    const { i, j, before } = rows[n] as (typeof rows)[number];
    anchors.push([i, j]);
    n = before;
  }
  let [i, j] = [0, 0];
  for (const [nextI, nextJ] of anchors.reverse()) {
    let [endI, endJ] = [nextI, nextJ];
    while (i < endI && j < endJ && a[i] === b[j]) pairs.set(i++, j++);
    while (i < endI && j < endJ && a[endI - 1] === b[endJ - 1]) pairs.set(--endI, --endJ);
    if (endI - i === endJ - j) while (i < endI) pairs.set(i++, j++);
    if (nextI < a.length) pairs.set(nextI, nextJ);
    i = nextI + 1;
    j = nextJ + 1;
  }
  return pairs;
}

/** What a person wrote, with the marks of the original's piece; undefined when it has others. */
export function fitted(written: Piece, original: Piece): string | undefined {
  const free = (original.is ?? []).map((is, i) => ({ is, n: i + 1 }));
  const numbers = (written.is ?? []).map((is) => {
    const at = free.findIndex((mark) => mark.is === is);
    return at < 0 ? undefined : free.splice(at, 1)[0]?.n;
  });
  if (numbers.includes(undefined)) return undefined;
  const text = written.text.replace(
    /<(\/?)(\d{1,4})(\/?)>/g,
    (_, close: string, n: string, alone: string) =>
      `<${close}${numbers[Number(n) - 1] ?? 0}${alone}>`,
  );
  // a person may leave a look out, and write at any length
  return marksFit(original, text) ? text : undefined;
}
const marksFit = (original: Piece, text: string) => {
  const marks = partsOf(text).some((part) => typeof part !== "string");
  if (!marks && !original.is?.length) return true;
  const only = (its: string) =>
    partsOf(its)
      .map((part) => {
        if (typeof part === "string") return "a";
        const [n] = Object.values(part);
        return "alone" in part ? `<${n}/>` : "open" in part ? `<${n}>` : `</${n}>`;
      })
      .join("");
  return !wrongIn({ ...original, text: only(original.text) }, `a${only(text)}`, true);
};

/** What of a translation goes into the new one. */
export interface Plan {
  /** What was written and nobody changed, neither there nor in the original, and by what it was asked:
   * it is asked again only for other terms. */
  before: Map<number, { text: string; asked: string }>;
  /** What a person wrote, where the original is as it was. */
  stays: Map<number, string>;
  /** What a person wrote, where the original has changed: the model reads it. */
  earlier: Map<number, string>;
  /** How many of a person's corrections are no more in it. */
  replaced: string[];
  /** The person changed more than words, or words that can't be placed: the old file must stay. */
  more: boolean;
}

export async function planOf(document: Taken, translation: Taken, made: Made): Promise<Plan> {
  const plan: Plan = {
    before: new Map(),
    stays: new Map(),
    earlier: new Map(),
    replaced: [],
    more: false,
  };
  const now = await printsOf(document.pieces);
  const written = await printsOf(translation.pieces);
  const places = aligned(
    made.pieces.map(([original]) => original),
    now,
  );
  const theirs = aligned(
    made.pieces.map(([, its], i) => its || `a person's ${i}`),
    written,
  );
  plan.more = theirs.size !== translation.pieces.length || !(await framed(translation, made.frame));
  for (const [i, j] of theirs) {
    const [original, its, asked] = made.pieces[i] as Made["pieces"][number];
    const theirPiece = translation.pieces[j] as Piece;
    const n = places.get(i);
    const piece = n === undefined ? undefined : document.pieces[n];
    const same = n !== undefined && now[n] === original;
    const text = piece && fitted(theirPiece, piece);
    if (its === written[j]) {
      if (same && asked && text !== undefined) plan.before.set(n, { text, asked });
      continue;
    }
    if (same && text !== undefined) plan.stays.set(n, text);
    else {
      plan.replaced.push(theirPiece.text.replace(/<[^<>]*>/g, "").slice(0, 80));
      if (same) plan.more = true;
      else if (n !== undefined) plan.earlier.set(n, theirPiece.text.replace(/<\/?\d+\/?>/g, ""));
    }
  }
  return plan;
}
