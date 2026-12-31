// The text of a paragraph, letter by letter with its place in the file, and new words put into it:
// only the letters that differ are written, each where the one it replaces was, so its formatting
// stays, and so does all that stands between them (a note's number, a bookmark, a picture).

import { decode } from "@statewalker/fragment.compare/xml";
import { SKIP } from "../content/word.js";
import { attr, type El, escaped, kid, type Splice, within } from "./tree.js";

/** A letter that is an element of its own. */
const MARKS: Record<string, string> = {
  "w:tab": "\t",
  "w:br": "\n",
  "w:cr": "\n",
  "w:noBreakHyphen": "\u2011",
};

/** Why letters cannot be changed: they are worked out by Word, or shown from elsewhere. */
export type Fixed = "field" | "binding" | "control" | "shape" | "break";

/** A stretch of a paragraph's text: a `w:t`, or an element that is one letter. */
interface Piece {
  el: El;
  text: string;
  /** Where it begins in the paragraph's text. */
  start: number;
  fixed: Fixed | undefined;
}

export interface Words {
  paragraph: El;
  text: string;
  pieces: Piece[];
}

/** The results of fields, in one part of a document. */
export interface Fields {
  /** What stands between the begin and the end of a field, by places in the text. */
  spans: { from: number; to: number; typed: boolean }[];
}

/** A field whose result a person types: Word does not work it out again. */
const TYPED = /^\s*(HYPERLINK|FORMTEXT)\b/i;

export function fieldsOf(xml: string, root: El): Fields {
  const spans: Fields["spans"] = [];
  const open: { from: number; code: string; coded: boolean }[] = [];
  if (!xml.includes("fldChar") && !xml.includes("fldSimple")) return { spans };
  for (const el of within(root)) {
    const now = open.at(-1);
    if (el.name === "w:fldSimple")
      spans.push({ from: el.at, to: el.end, typed: TYPED.test(attr(xml, el, "w:instr") ?? "") });
    else if (el.name === "w:instrText" && now && !now.coded)
      now.code += decode(xml.slice(el.inner, el.close));
    else if (el.name === "w:fldChar") {
      const type = attr(xml, el, "w:fldCharType");
      if (type === "begin") open.push({ from: el.at, code: "", coded: false });
      else if (type === "separate" && now) now.coded = true;
      else if (type === "end" && now) {
        open.pop();
        spans.push({ from: now.from, to: el.end, typed: TYPED.test(now.code) });
      }
    }
  }
  // one that never ends goes on to the end
  for (const { from } of open) spans.push({ from, to: xml.length, typed: false });
  return { spans };
}

/** Whether `at` is in what Word works out. */
export const worked = ({ spans }: Fields, at: number) =>
  spans.some(({ from, to, typed }) => !typed && from < at && at < to);

/** Why nothing in `el` can be changed, by what it is in. */
function fixedBy(xml: string, el: El, memo: Map<El, Fixed | undefined>): Fixed | undefined {
  if (memo.has(el)) return memo.get(el);
  let fixed = el.parent && fixedBy(xml, el.parent, memo);
  if (!fixed && el.name === "w:sdt") {
    const properties = kid(el, "w:sdtPr");
    const lock = kid(properties, "w:lock");
    if (properties?.kids.some(({ name }) => /:dataBinding$/.test(name))) fixed = "binding";
    else if (lock && /ontentLocked$/.test(attr(xml, lock, "w:val") ?? "")) fixed = "control";
  }
  // the shape's older copy would keep the old words
  if (!fixed && el.name === "mc:AlternateContent" && el.kids.some((k) => k.name === "mc:Fallback"))
    fixed = "shape";
  memo.set(el, fixed);
  return fixed;
}

/** The reader of a part's paragraphs. */
export function reader(xml: string, root: El) {
  const fields = fieldsOf(xml, root);
  const memo = new Map<El, Fixed | undefined>();
  const fixedAt = (el: El) =>
    fixedBy(xml, el, memo) ?? (worked(fields, el.at) ? "field" : undefined);
  return {
    fields,
    fixedAt,
    /** The text of `paragraph`, as the document's reader gives it (../content/word.ts). */
    words(paragraph: El): Words {
      const pieces: Piece[] = [];
      let text = "";
      const read = (el: El, run: boolean) => {
        for (const k of el.kids) {
          if (SKIP.test(k.name) || k.name === "w:p") continue;
          const own = k.name === "w:t" ? decode(xml.slice(k.inner, k.close)) : run && MARKS[k.name];
          if (own) {
            pieces.push({ el: k, text: own, start: text.length, fixed: fixedAt(k) });
            text += own;
          }
          if (k.name !== "w:t") read(k, run || k.name === "w:r");
        }
      };
      read(paragraph, false);
      return { paragraph, text, pieces };
    },
  };
}
export type Reader = ReturnType<typeof reader>;

// ---- finding words ---------------------------------------------------------------------------

/** A text with its letters that look alike as one, each still one letter: what is asked for with
 * plain spaces, quotes and hyphens is found where the document has its own. */
export const plain = (text: string) =>
  text
    .replace(/[\s\u00a0\u202f\u2009]/g, " ")
    .replace(/[\u2018\u2019\u201a\u02bc]/g, "'")
    .replace(/[\u201c\u201d\u201e]/g, '"')
    .replace(/[\u2010\u2011]/g, "-");

/** Where `words` is in `text`, one after another. */
export function places(text: string, words: string): number[] {
  const found: number[] = [];
  for (let at = text.indexOf(words); at >= 0 && words; at = text.indexOf(words, at + words.length))
    found.push(at);
  return found;
}

// ---- what differs ----------------------------------------------------------------------------

/** The most compared word by word: the product of the two texts' words. */
const MOST = 4_000_000;
const wordsIn = (text: string) => text.match(/[\p{L}\p{M}\p{N}]+|\s+|[^\p{L}\p{M}\p{N}\s]/gu) ?? [];

/** The pieces of `old` that are otherwise in `next`: word by word, the longest text both have
 * kept. Words are the same that `look` the same. */
export function differences(old: string, next: string, look = plain): Splice[] {
  const [a, b] = [wordsIn(old), wordsIn(next)];
  const [x, y] = [a, b].map((list) => list.map(look)) as [string[], string[]];
  let start = 0;
  while (start < x.length && start < y.length && x[start] === y[start]) start++;
  let [i, k] = [x.length, y.length];
  while (i > start && k > start && x[i - 1] === y[k - 1]) {
    i--;
    k--;
  }
  const [n, m] = [i - start, k - start];
  const kept: [number, number][] = [];
  if (n && m && n * m <= MOST) {
    // the length of the longest text both have, from each pair of words on
    const row = m + 1;
    const best = new Uint32Array((n + 1) * row);
    for (let p = n - 1; p >= 0; p--)
      for (let q = m - 1; q >= 0; q--)
        best[p * row + q] =
          x[start + p] === y[start + q]
            ? (best[(p + 1) * row + q + 1] as number) + 1
            : Math.max(best[(p + 1) * row + q] as number, best[p * row + q + 1] as number);
    for (let [p, q] = [0, 0]; p < n && q < m; ) {
      if (x[start + p] === y[start + q]) kept.push([start + p++, start + q++]);
      else if ((best[(p + 1) * row + q] as number) >= (best[p * row + q + 1] as number)) p++;
      else q++;
    }
  }
  // a space alone (a line end is more than one) between two changes is no reason to make two of them
  const solid = kept.filter(
    ([p, q], j) =>
      !/^[^\S\n]+$/.test(a[p] ?? "") ||
      (kept[j - 1]?.[0] === p - 1 && kept[j - 1]?.[1] === q - 1) ||
      (kept[j + 1]?.[0] === p + 1 && kept[j + 1]?.[1] === q + 1),
  );
  const found: Splice[] = [];
  const lengths = [0];
  for (const word of a) lengths.push((lengths.at(-1) as number) + word.length);
  let [p, q] = [start, start];
  for (const [toP, toQ] of [...solid, [i, k] as const]) {
    if (toP > p || toQ > q)
      found.push({
        from: lengths[p] as number,
        to: lengths[toP] as number,
        text: b.slice(q, toQ).join(""),
      });
    [p, q] = [toP + 1, toQ + 1];
  }
  return found;
}

// ---- writing words ---------------------------------------------------------------------------

/** Where the letter `n` of a text's element is in its source, written `&amp;` or not. */
export function placeIn(raw: string, n: number): number {
  let letters = 0;
  let at = 0;
  while (letters < n && at < raw.length) {
    const named = raw[at] === "&" && /^&[^;&\s]{1,10};/.exec(raw.slice(at, at + 12))?.[0];
    letters += named ? decode(named).length : 1;
    at += named ? named.length : 1;
  }
  return at;
}

const PRESERVE = ' xml:space="preserve"';
/** Text as what a run holds. */
export const runText = (text: string) =>
  text
    .split(/([\t\n\u2011])/)
    .map((part) =>
      part === "\t"
        ? "<w:tab/>"
        : part === "\n"
          ? "<w:br/>"
          : part === "\u2011"
            ? "<w:noBreakHyphen/>"
            : part && `<w:t${PRESERVE}>${escaped(part)}</w:t>`,
    )
    .join("");
/** Text put among the letters of a `w:t`. */
const inText = (text: string) =>
  /[\t\n\u2011]/.test(text) ? `</w:t>${runText(text)}<w:t${PRESERVE}>` : escaped(text);

/** What stands in the way of a change. */
export class InTheWay extends Error {
  readonly by: Fixed;
  constructor(by: Fixed) {
    super(by);
    this.by = by;
  }
}

/** The splices that make `words` say `changes`, each a piece of its text. */
export function rewrite(xml: string, words: Words, changes: readonly Splice[]): Splice[] {
  const splices: Splice[] = [];
  const touched = new Set<El>();
  const refuse = ({ fixed }: Piece) => {
    if (fixed) throw new InTheWay(fixed);
  };
  const inside = (piece: Piece, at: number) =>
    piece.el.inner + placeIn(xml.slice(piece.el.inner, piece.el.close), at - piece.start);
  const isText = ({ el }: Piece) => el.name === "w:t";
  for (const { from, to, text } of changes) {
    const gone = words.pieces.filter((p) => p.start < to && p.start + p.text.length > from);
    gone.forEach(refuse);
    if (gone.some(({ el }) => el.name === "w:br" && isPageBreak(xml, el)))
      throw new InTheWay("break");
    if (gone.length) {
      gone.forEach((piece, i) => {
        const into = i ? "" : text;
        touched.add(piece.el);
        if (isText(piece))
          splices.push({
            from: inside(piece, Math.max(from, piece.start)),
            to: inside(piece, Math.min(to, piece.start + piece.text.length)),
            text: inText(into),
          });
        else splices.push({ from: piece.el.at, to: piece.el.end, text: runText(into) });
      });
      continue;
    }
    // put between two letters: it goes on as the one before it, where that can be changed
    const before = words.pieces.find((p) => p.start < from && p.start + p.text.length >= from);
    const after = words.pieces.find((p) => p.start === from);
    const linked = (p: Piece | undefined) => !!p && isLinked(p.el);
    const beside =
      before &&
      !before.fixed &&
      !(from === before.start + before.text.length && linked(before) && after && !linked(after))
        ? before
        : after && !after.fixed
          ? after
          : (before ?? after);
    if (!beside) throw new Error("A paragraph without text has no place for a change");
    refuse(beside);
    touched.add(beside.el);
    if (isText(beside)) {
      const at = inside(beside, from);
      splices.push({ from: at, to: at, text: inText(text) });
    } else {
      const at = beside === before ? beside.el.end : beside.el.at;
      splices.push({ from: at, to: at, text: runText(text) });
    }
  }
  for (const el of touched) {
    if (el.name === "w:t" && !xml.slice(el.at, el.inner).includes("xml:space"))
      splices.push({ from: el.inner - 1, to: el.inner - 1, text: PRESERVE });
    splices.push(...typedOver(el, splices));
  }
  return splices;
}

/** A line end that begins a page or a column. */
export const isPageBreak = (xml: string, el: El) =>
  /^(page|column)$/.test(attr(xml, el, "w:type") ?? "");

function isLinked(el: El): boolean {
  for (let at = el.parent; at; at = at.parent) if (at.name === "w:hyperlink") return true;
  return false;
}

/** A content control that shows what to type is filled in: its words are no longer that. */
function* typedOver(text: El, already: readonly Splice[]): Generator<Splice> {
  const cut = (el: El | undefined): Splice[] =>
    el && !already.some((s) => s.from === el.at) ? [{ from: el.at, to: el.end, text: "" }] : [];
  let run: El | undefined;
  for (let at = text.parent; at; at = at.parent) {
    if (at.name === "w:r") run = at;
    if (at.name !== "w:sdt") continue;
    const shown = kid(kid(at, "w:sdtPr"), "w:showingPlcHdr");
    if (!shown) return;
    yield* cut(shown);
    const style = kid(kid(run, "w:rPr"), "w:rStyle");
    yield* cut(style);
    return;
  }
}
