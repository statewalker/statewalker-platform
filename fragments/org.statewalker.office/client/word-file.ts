// Saving a Word document edited on Extend's engine without losing what the engine does not keep.
//
// The engine writes a paragraph it changed from its own model, and its model has no place for much
// of what Word puts in one: formatting a paragraph takes its footnotes, comments, bookmarks, fields,
// formulas, content controls and tracked changes out of the file. So its file is not the one saved.
// Three files are compared: the one on disk (`original`), what the engine writes of it unedited
// (`exported`), and what it writes now (`edited`). Where the last two agree nothing was edited, and
// the original's own bytes stay; a paragraph that differs is written again on the original's
// structure, with the engine's text and formatting.

import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const MATH = "http://schemas.openxmlformats.org/officeDocument/2006/math";

/** What a document would lose: shown to the person before the file is written. */
export type Kept = "comment" | "note" | "field" | "bookmark" | "control" | "change" | "formula";

export interface MergedWord {
  bytes: Uint8Array;
  /** What could not be kept, without having been deleted by the person. */
  lost: Partial<Record<Kept, number>>;
}

/** The parts cannot be compared one to one. */
class Unlike extends Error {}

export function mergeWord(
  original: Uint8Array,
  exported: Uint8Array,
  edited: Uint8Array,
): MergedWord {
  const before = unzipSync(original);
  const base = unzipSync(exported);
  const now = unzipSync(edited);
  const parts: Record<string, Uint8Array> = {};
  const lost: Count = new Map();
  for (const [name, bytes] of Object.entries(before)) {
    const [was, is] = [base[name], now[name]];
    // a part the engine never wrote stays; one it took out while editing goes
    if (!is) {
      if (!was) parts[name] = bytes;
    } else if (was && same(was, is)) parts[name] = bytes;
    else if (was && /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/.test(name)) {
      const merged = mergePart(strFromU8(bytes), strFromU8(was), strFromU8(is));
      parts[name] = strToU8(merged.xml);
      for (const [kind, n] of merged.lost) add(lost, kind, n);
    } else parts[name] = is;
  }
  for (const [name, bytes] of Object.entries(now))
    if (!before[name] && !(base[name] && same(base[name], bytes))) parts[name] = bytes;
  return { bytes: zipSync(parts), lost: Object.fromEntries(lost) };
}

const same = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((byte, i) => byte === b[i]);

type Count = Map<Kept, number>;
const add = (count: Count, kind: Kept, n = 1) => count.set(kind, (count.get(kind) ?? 0) + n);

const parse = (xml: string) => {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Unlike();
  return doc;
};
const xmlOf = (node: Node) => new XMLSerializer().serializeToString(node);

function mergePart(original: string, exported: string, edited: string) {
  const before = parse(original);
  const had = inventory(before.documentElement);
  const dropped: Count = new Map();
  let xml: string;
  try {
    const [o, b, n] = [before, parse(exported), parse(edited)].map(
      (d) => child(d.documentElement, "body") ?? d.documentElement,
    ) as [Element, Element, Element];
    mergeBlocks(o, b, n, dropped);
    if (!balanced(before.documentElement)) throw new Unlike();
    xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${xmlOf(before.documentElement)}`;
  } catch (e) {
    if (!(e instanceof Unlike)) throw e;
    // the engine's own part, and what it left out is told
    dropped.clear();
    xml = edited;
  }
  const has = inventory(parse(xml).documentElement);
  const lost: Count = new Map();
  for (const [kind, n] of had) {
    const missing = n - (has.get(kind) ?? 0) - (dropped.get(kind) ?? 0);
    if (missing > 0) lost.set(kind, missing);
  }
  return { xml, lost };
}

// ---- what is counted -------------------------------------------------------------------------

const KINDS: Record<string, Kept> = {
  commentReference: "comment",
  footnoteReference: "note",
  endnoteReference: "note",
  fldSimple: "field",
  bookmarkStart: "bookmark",
  sdt: "control",
  ins: "change",
  del: "change",
  moveFrom: "change",
  moveTo: "change",
};
function kindOf(e: Element): Kept | undefined {
  if (e.namespaceURI === MATH) return e.localName === "oMath" ? "formula" : undefined;
  if (e.namespaceURI !== W) return undefined;
  if (e.localName === "fldChar") return attr(e, "fldCharType") === "begin" ? "field" : undefined;
  // a mark in the properties (an inserted row, a paragraph's end) is formatting, not content
  if (/^(ins|del)$/.test(e.localName) && /Pr$/.test(e.parentElement?.localName ?? "")) return;
  return KINDS[e.localName];
}
function inventory(root: Element, count: Count = new Map()): Count {
  const kind = kindOf(root);
  if (kind) add(count, kind);
  for (const e of root.children) inventory(e, count);
  return count;
}

/** Whether every field that begins ends, in order: Word refuses a document where one does not. */
function balanced(root: Element): boolean {
  let open = 0;
  for (const e of root.getElementsByTagNameNS(W, "fldChar")) {
    const type = attr(e, "fldCharType");
    if (type === "begin") open++;
    else if (type === "end" && --open < 0) return false;
  }
  return open === 0;
}

const attr = (e: Element, name: string) => e.getAttributeNS(W, name);
const isW = (e: Element, name: string) => e.namespaceURI === W && e.localName === name;
const child = (e: Element, name: string) => [...e.children].find((c) => isW(c, name));

// ---- blocks: paragraphs and tables -------------------------------------------------------------

/** A container's paragraphs and tables, those inside block-level wrappers (a content control
 * around the table of contents) included: the engine may leave the wrapper out. */
function blocksOf(container: Element): Element[] {
  return [...container.children].flatMap((e) => {
    if (e.namespaceURI !== W) return [];
    if (/^(p|tbl|sectPr)$/.test(e.localName)) return [e];
    return /^(sdt|sdtContent|customXml|footnote|endnote)$/.test(e.localName) ? blocksOf(e) : [];
  });
}

/** Makes `o` (the original's container) say what `n` says, given `b`, its unedited export. */
function mergeBlocks(o: Element, b: Element, n: Element, dropped: Count): void {
  const [os, bs, ns] = [blocksOf(o), blocksOf(b), blocksOf(n)];
  if (os.length !== bs.length || os.some((e, i) => e.localName !== bs[i]?.localName))
    throw new Unlike();
  const keys = bs.map(xmlOf);
  const nows = ns.map(xmlOf);
  let last: Element | undefined;
  for (const gap of gapsOf(keys, nows)) {
    if (gap.from > 0) last = os[gap.from - 1];
    // a table is edited in place: its cells are containers
    const [ot, nt] = [os, ns].map((list, k) =>
      list
        .slice(...((k ? [gap.nowFrom, gap.nowTo] : [gap.from, gap.to]) as [number, number]))
        .map((e, i) => ({ e, i: i + (k ? gap.nowFrom : gap.from) }))
        .filter(({ e }) => e.localName !== "p"),
    ) as { e: Element; i: number }[][];
    const paired =
      ot?.length === nt?.length && !!ot?.every(({ e }, i) => e.localName === nt?.[i]?.e.localName);
    let [i, k] = [gap.from, gap.nowFrom];
    for (const stop of [
      ...(paired
        ? (ot ?? []).map((t, x) => ({ i: t.i, k: (nt as { i: number }[])[x]?.i ?? 0 }))
        : []),
      { i: gap.to, k: gap.nowTo },
    ]) {
      last = replace(
        os.slice(i, stop.i),
        bs.slice(i, stop.i),
        ns.slice(k, stop.k),
        last,
        o,
        dropped,
      );
      const [table, was, is] = [os[stop.i], bs[stop.i], ns[stop.k]];
      if (stop.i < gap.to && table && was && is) last = mergeTable(table, was, is, dropped);
      [i, k] = [stop.i + 1, stop.k + 1];
    }
  }
}

/** Puts `ns` where `os` are (after `last` when there are none), and returns the last one. */
function replace(
  os: Element[],
  bs: Element[],
  ns: Element[],
  last: Element | undefined,
  container: Element,
  dropped: Count,
): Element | undefined {
  const paragraphs = [...os, ...ns].every((e) => e.localName === "p");
  const made =
    paragraphs && os.length && ns.length
      ? paragraphsOn(os, bs, ns, dropped)
      : ns.map((e) => container.ownerDocument.importNode(e, true));
  // blocks taken out by the person: what they held went with them
  if (!ns.length) for (const e of os) inventory(e, dropped);
  const first = os[0];
  if (first) first.before(...made);
  else if (last) last.after(...made);
  else container.prepend(...made);
  for (const e of os) {
    const parent = e.parentElement;
    e.remove();
    // a wrapper left with nothing in it is no document
    if (parent && isW(parent, "sdtContent") && !parent.children.length)
      parent.parentElement?.remove();
  }
  return made.at(-1) ?? last;
}

/** The engine's table (it writes all of one it changed anew), each cell that is still there with
 * the original's content. */
function mergeTable(o: Element, b: Element, n: Element, dropped: Count): Element {
  const made = o.ownerDocument.importNode(n, true);
  if (o.localName === "tbl") {
    const rows = (t: Element) => [...t.children].filter((e) => isW(e, "tr"));
    const cells = (t: Element) => [...t.children].filter((e) => isW(e, "tc"));
    const [or, br, nr] = [rows(o), rows(b), rows(made)];
    if (or.length !== br.length) throw new Unlike();
    for (const [i, k] of pairs(or, br, nr, dropped)) {
      const [oc, bc, nc] = [or[i], br[i], nr[k]].map((r) => cells(r as Element)) as [
        Element[],
        Element[],
        Element[],
      ];
      if (oc.length !== bc.length) throw new Unlike();
      for (const [x, y] of pairs(oc, bc, nc, dropped)) {
        const [from, to] = [oc[x] as Element, nc[y] as Element];
        mergeBlocks(from, bc[x] as Element, to, dropped);
        for (const e of [...to.children]) if (!isW(e, "tcPr")) e.remove();
        to.append(...[...from.children].filter((e) => !isW(e, "tcPr")));
      }
    }
  }
  o.replaceWith(made);
  return made;
}

/** Which of `bs` (rows, or cells) is which of `ns`, by their text; as many of them between two that
 * are the same are the same in order. One taken out by the person takes what it held with it. */
function pairs(os: Element[], bs: Element[], ns: Element[], dropped: Count): [number, number][] {
  const text = (e: Element) => e.textContent ?? "";
  const found: [number, number][] = [];
  let [i, k] = [0, 0];
  for (const gap of [
    ...gapsOf(bs.map(text), ns.map(text)),
    { from: bs.length, to: bs.length, nowFrom: ns.length, nowTo: ns.length },
  ]) {
    while (i < gap.from) found.push([i++, k++]);
    if (gap.to - gap.from === gap.nowTo - gap.nowFrom) while (i < gap.to) found.push([i++, k++]);
    else if (gap.nowTo === gap.nowFrom)
      for (const e of os.slice(gap.from, gap.to)) inventory(e, dropped);
    [i, k] = [gap.to, gap.nowTo];
  }
  return found;
}

// ---- lists compared ----------------------------------------------------------------------------

interface Gap {
  from: number;
  to: number;
  nowFrom: number;
  nowTo: number;
}

/** The most pairs compared: beyond, what lies between the common ends counts as replaced. */
const PAIRS = 4_000_000;

/** The runs of `a` that `b` has otherwise, in order; what is between them is in both. */
export function gapsOf<T>(a: ArrayLike<T>, b: ArrayLike<T>): Gap[] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let [n, m] = [a.length, b.length];
  while (n > start && m > start && a[n - 1] === b[m - 1]) [n, m] = [n - 1, m - 1];
  const [rows, columns] = [n - start, m - start];
  if (!rows && !columns) return [];
  const whole = [{ from: start, to: n, nowFrom: start, nowTo: m }];
  if (!rows || !columns || rows * columns > PAIRS) return whole;
  // the longest common part of the two middles
  const width = columns + 1;
  const best = new Uint32Array((rows + 1) * width);
  for (let i = rows - 1; i >= 0; i--)
    for (let j = columns - 1; j >= 0; j--)
      best[i * width + j] =
        a[start + i] === b[start + j]
          ? (best[(i + 1) * width + j + 1] as number) + 1
          : Math.max(best[(i + 1) * width + j] as number, best[i * width + j + 1] as number);
  const gaps: Gap[] = [];
  let [i, j] = [0, 0];
  let gap: Gap | undefined;
  while (i < rows || j < columns) {
    if (i < rows && j < columns && a[start + i] === b[start + j]) {
      gap = undefined;
      i++;
      j++;
      continue;
    }
    if (!gap) {
      gap = { from: start + i, to: start + i, nowFrom: start + j, nowTo: start + j };
      gaps.push(gap);
    }
    const down = i < rows ? (best[(i + 1) * width + j] as number) : -1;
    const right = j < columns ? (best[i * width + j + 1] as number) : -1;
    if (down >= right) gap.to = start + ++i;
    else gap.nowTo = start + ++j;
  }
  return gaps;
}

// ---- paragraphs, as what they are made of ------------------------------------------------------

/** One thing of a paragraph, in order: a character (or a picture, which counts as one), the edge of
 * a wrapper around some of them, or a mark between two of them. */
type Token =
  | { type: "char"; char: string; run: Element; node: Element; link?: Element }
  | { type: "open" | "close"; wrapper: Element }
  | { type: "mark"; run?: Element; node: Element }
  | { type: "end"; paragraph: Element };

const PICTURE = "\uFFFC";
const ONE: Record<string, string> = {
  tab: "\t",
  br: "\n",
  cr: "\n",
  noBreakHyphen: "\u2011",
  softHyphen: "\u00AD",
  drawing: PICTURE,
  pict: PICTURE,
  object: PICTURE,
  AlternateContent: PICTURE,
};
/** Around characters: kept around those that stay. A link is not one: it is the engine's. */
const WRAPPERS = /^(ins|del|moveFrom|moveTo|sdt|smartTag|fldSimple|customXml|dir|bdo)$/;

function tokensOf(paragraph: Element): Token[] {
  const tokens: Token[] = [];
  const inRun = (run: Element, link?: Element) => {
    for (const node of run.children) {
      if (isW(node, "rPr") || isW(node, "lastRenderedPageBreak")) continue;
      if (isW(node, "t"))
        for (const char of (node.textContent ?? "").split(""))
          tokens.push({ type: "char", char, run, node, link });
      else if (ONE[node.localName] && node.namespaceURI !== MATH)
        tokens.push({ type: "char", char: ONE[node.localName] as string, run, node, link });
      else tokens.push({ type: "mark", run, node });
    }
  };
  const inside = (container: Element, link?: Element) => {
    for (const e of container.children) {
      if (isW(e, "pPr") || /Pr$/.test(e.localName) || isW(e, "proofErr")) continue;
      if (isW(e, "r")) inRun(e, link);
      else if (isW(e, "hyperlink")) inside(e, e);
      else if (isW(e, "sdtContent")) inside(e, link);
      else if (e.namespaceURI === W && WRAPPERS.test(e.localName)) {
        tokens.push({ type: "open", wrapper: e });
        inside(e, link);
        tokens.push({ type: "close", wrapper: e });
      } else tokens.push({ type: "mark", node: e });
    }
  };
  inside(paragraph);
  tokens.push({ type: "end", paragraph });
  return tokens;
}

type Char = Extract<Token, { type: "char" | "end" }>;
const isChar = (t: Token): t is Char => t.type === "char" || t.type === "end";
const charOf = (t: Char) => (t.type === "end" ? "\u2029" : t.char);

const styleOf = (e: Element | undefined, name: "rPr" | "pPr") => {
  const style = e && child(e, name);
  return style ? xmlOf(style) : "";
};

/** What ends something before it, when it is met: text typed there comes after it. */
const closes = (t: Token) =>
  t.type === "close" ||
  (t.type === "mark" &&
    (/^(commentRangeEnd|bookmarkEnd|commentReference|footnoteReference|endnoteReference)$/.test(
      t.node.localName,
    ) ||
      t.node.namespaceURI === MATH ||
      (isW(t.node, "fldChar") && attr(t.node, "fldCharType") === "end")));

/** The paragraphs `ns` on the structure of `os`: the text and its formatting are `ns`', the marks
 * and the wrappers `os`'. `bs` are `os` as the engine writes them unedited. */
function paragraphsOn(os: Element[], bs: Element[], ns: Element[], dropped: Count): Element[] {
  const doc = (os[0] as Element).ownerDocument;
  const tokens = os.flatMap(tokensOf);
  const old = tokens.filter(isChar);
  const base = bs.flatMap(tokensOf).filter(isChar);
  let now = ns.flatMap(tokensOf).filter(isChar);
  // the engine reads some of it otherwise (a symbol): its own paragraphs, and the loss is counted
  if (old.length !== base.length || old.some((t, i) => charOf(t) !== charOf(base[i] as Char)))
    return ns.map((e) => doc.importNode(e, true));
  now = withoutDrawn(tokens, old, now);

  // which characters stay, and what is typed before each
  const kept = new Map<Char, Char>();
  const typed = new Map<number, Char[]>();
  let [i, k] = [0, 0];
  for (const gap of [
    ...gapsOf(old.map(charOf), now.map(charOf)),
    { from: old.length, to: old.length, nowFrom: now.length, nowTo: now.length },
  ]) {
    while (i < gap.from) kept.set(old[i++] as Char, now[k++] as Char);
    if (gap.nowTo > gap.nowFrom) typed.set(gap.to, now.slice(gap.nowFrom, gap.nowTo));
    [i, k] = [gap.to, gap.nowTo];
  }
  const baseOf = new Map(old.map((t, at) => [t, base[at] as Char]));
  const gone = emptied(tokens, kept, typed, dropped);

  // a link the engine makes of a cross-reference, which the original writes as a field
  const all = (name: string) => os.flatMap((p) => [...p.getElementsByTagNameNS(W, name)]);
  const real = new Set(all("hyperlink").map((e) => attr(e, "anchor")));
  const fields = all("instrText").map((e) => e.textContent?.trim().split(/\s+/) ?? []);
  const linkOf = (t: Char | undefined) => {
    if (t?.type !== "char" || !t.link) return undefined;
    const anchor = attr(t.link, "anchor");
    return anchor && !real.has(anchor) && fields.some((words) => words.includes(anchor))
      ? undefined
      : t.link;
  };

  const out = new Writer(doc);
  const write = (t: Char, from?: Char) => {
    const was = from && baseOf.get(from);
    if (t.type === "end") {
      const p = t.paragraph;
      const unchanged =
        from?.type === "end" &&
        was?.type === "end" &&
        styleOf(was.paragraph, "pPr") === styleOf(p, "pPr");
      out.end(unchanged ? child(from.paragraph, "pPr") : child(p, "pPr"));
      return;
    }
    const own = from?.type === "char" && was?.type === "char" ? { from, was } : undefined;
    const run = own && styleOf(own.was.run, "rPr") === styleOf(t.run, "rPr") ? own.from.run : t.run;
    const node =
      own && t.char === PICTURE && xmlOf(own.was.node) === xmlOf(t.node) ? own.from.node : t.node;
    out.char(t.char, node, run, linkOf(t));
  };

  let at = 0; // characters of the original met
  // once more after the last one, for what is typed at the very end
  for (let x = 0; x <= tokens.length; ) {
    // the marks and edges up to the next character, and what is typed among them
    let next = x;
    while (next < tokens.length && !isChar(tokens[next] as Token)) next++;
    const between = tokens.slice(x, next);
    const place = between.reduce((last, t, y) => (closes(t) ? y + 1 : last), 0);
    const add = typed.get(at) ?? [];
    between.forEach((t, y) => {
      if (y === place) for (const c of add) write(c);
      if (!gone.has(t)) out.token(t);
    });
    if (place === between.length) for (const c of add) write(c);
    const t = tokens[next] as Char | undefined;
    if (t) {
      const n = kept.get(t);
      if (n) write(n, t);
      at++;
    }
    x = next + 1;
  }
  return out.paragraphs;
}

/** Typing in a paragraph with a formula, or a new line in one with a note, makes the engine take
 * what it draws there (the formula's text, the note's number) for text: taken out again. */
function withoutDrawn(tokens: Token[], old: Char[], now: Char[]): Char[] {
  let result = now;
  let at = 0;
  const text = old.map(charOf).join("");
  for (const t of tokens) {
    if (isChar(t)) {
      at++;
      continue;
    }
    const drawn = t.type === "mark" ? drawnAs(t.node) : "";
    if (!drawn || text.startsWith(drawn, at)) continue;
    // where the mark is now, as what is around it says: before the same end, or after the same start
    const all = result.map(charOf).join("");
    for (const from of [at, all.length - (text.length - at) - drawn.length])
      if (
        all.startsWith(drawn, from) &&
        (all.slice(0, from) === text.slice(0, at) ||
          all.slice(from + drawn.length) === text.slice(at))
      ) {
        result = [...result.slice(0, from), ...result.slice(from + drawn.length)];
        break;
      }
  }
  return result;
}
function drawnAs(node: Element): string {
  if (node.namespaceURI === MATH) return node.textContent ?? "";
  if (!isW(node, "footnoteReference") && !isW(node, "endnoteReference")) return "";
  const notes = [...node.ownerDocument.getElementsByTagNameNS(W, node.localName)];
  return String(notes.indexOf(node) + 1);
}

/** The marks and wrappers that went with the text the person deleted: those around nothing now,
 * and those in the middle of it. Counted in `dropped`. */
function emptied(
  tokens: Token[],
  kept: Map<Char, Char>,
  typed: Map<number, Char[]>,
  dropped: Count,
): Set<Token> {
  const gone = new Set<Token>();
  const drop = (from: number, to: number) => {
    for (const t of tokens.slice(from, to + 1)) {
      if (isChar(t) || gone.has(t)) continue;
      gone.add(t);
      if (t.type === "close") continue;
      const kind = kindOf(t.type === "mark" ? t.node : t.wrapper);
      if (kind) add(dropped, kind);
    }
  };
  /** Whether there was text between two tokens, and all of it went. */
  const deleted = (from: number, to: number) => {
    const chars = tokens.slice(from, to).filter(isChar);
    return chars.length > 0 && !chars.some((t) => kept.has(t));
  };
  const opened = new Map<unknown, number>();
  const fields: { begin: number; result?: number }[] = [];
  tokens.forEach((t, i) => {
    if (t.type === "open") opened.set(t.wrapper, i);
    else if (t.type === "close") {
      const from = opened.get(t.wrapper) as number;
      if (deleted(from, i)) drop(from, i);
    } else if (t.type === "mark") {
      const { node } = t;
      const id = attr(node, "id");
      if (isW(node, "commentRangeStart")) opened.set(`comment ${id}`, i);
      else if (isW(node, "commentReference")) {
        const from = opened.get(`comment ${id}`);
        if (from !== undefined && deleted(from, i)) {
          for (let x = from; x <= i; x++) {
            const m = tokens[x] as Token;
            if (m.type === "mark" && /^comment/.test(m.node.localName) && attr(m.node, "id") === id)
              drop(x, x);
          }
        }
      } else if (isW(node, "fldChar")) {
        const type = attr(node, "fldCharType");
        if (type === "begin") fields.push({ begin: i });
        else if (type === "separate") Object.assign(fields.at(-1) ?? {}, { result: i });
        else {
          const field = fields.pop();
          if (field?.result !== undefined && deleted(field.result, i)) drop(field.begin, i);
        }
      }
    }
  });
  // a note, a formula or a deletion in the middle of deleted text
  let at = 0;
  const chars = tokens.filter(isChar);
  tokens.forEach((t, i) => {
    if (isChar(t)) {
      at++;
      return;
    }
    const alone =
      t.type === "mark" &&
      (t.node.namespaceURI === MATH || /noteReference$/.test(t.node.localName));
    const [previous, next] = [chars[at - 1], chars[at]];
    if (alone && previous && next && !kept.has(previous) && !kept.has(next) && !typed.has(at))
      drop(i, i);
  });
  return gone;
}

// ---- writing paragraphs ------------------------------------------------------------------------

/** The order Word wants a run's properties in; the engine writes some out of it. */
const RUN_ORDER =
  "rStyle rFonts b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint noProof snapToGrid vanish webHidden color spacing w kern position sz szCs highlight u effect bdr shd fitText vertAlign rtl cs em lang eastAsianLayout specVanish oMath".split(
    " ",
  );

class Writer {
  paragraphs: Element[] = [];
  #doc: Document;
  #paragraph: Element;
  /** The wrappers open around what comes, outermost first: the original's and the copy in use. */
  #open: { of: Element; copy: Element; content: Element }[] = [];
  #link?: { of: Element; copy: Element };
  #run?: { of: Element; copy: Element; text?: Element };

  constructor(doc: Document) {
    this.#doc = doc;
    this.#paragraph = doc.createElementNS(W, "w:p");
  }

  token(t: Token): void {
    if (t.type === "open") {
      this.#leave();
      this.#enter(t.wrapper);
    } else if (t.type === "close") {
      this.#leave();
      this.#open.pop();
    } else if (t.type === "mark") {
      if (!t.run) {
        this.#leave();
        this.#content().append(this.#doc.importNode(t.node, true));
      } else {
        if (this.#run?.of !== t.run) this.#start(t.run, this.#link?.copy ?? this.#content());
        this.#add(t.node);
      }
    }
  }

  char(char: string, node: Element, run: Element, link: Element | undefined): void {
    if (this.#link?.of !== link) {
      this.#leave();
      if (link) {
        const copy = this.#doc.importNode(link, false) as Element;
        this.#content().append(copy);
        this.#link = { of: link, copy };
      }
    }
    if (this.#run?.of !== run) this.#start(run, this.#link?.copy ?? this.#content());
    if (!isW(node, "t")) {
      this.#add(node);
      return;
    }
    const current = this.#run as { copy: Element; text?: Element };
    if (!current.text) {
      current.text = this.#doc.createElementNS(W, "w:t");
      current.text.setAttribute("xml:space", "preserve");
      current.copy.append(current.text);
    }
    current.text.append(char);
  }

  /** Ends the paragraph; a wrapper still open goes on in the next one. */
  end(style: Element | undefined): void {
    this.#leave();
    if (style) this.#paragraph.prepend(this.#doc.importNode(style, true));
    this.#paragraph.normalize();
    this.paragraphs.push(this.#paragraph);
    this.#paragraph = this.#doc.createElementNS(W, "w:p");
    const open = this.#open.map((w) => w.of);
    this.#open = [];
    for (const wrapper of open) {
      this.#enter(wrapper);
      // the second half of a control is another control
      const style = child(this.#open.at(-1)?.copy as Element, "sdtPr");
      if (style) child(style, "id")?.remove();
    }
  }

  #content = () => this.#open.at(-1)?.content ?? this.#paragraph;

  #leave(): void {
    this.#link = undefined;
    this.#run = undefined;
  }

  #enter(wrapper: Element): void {
    const copy = this.#doc.importNode(wrapper, false) as Element;
    for (const e of wrapper.children)
      if (/Pr$/.test(e.localName)) copy.append(this.#doc.importNode(e, true));
    let content = copy;
    if (isW(wrapper, "sdt")) {
      content = this.#doc.createElementNS(W, "w:sdtContent");
      copy.append(content);
    }
    this.#content().append(copy);
    this.#open.push({ of: wrapper, copy, content });
  }

  #start(run: Element, into: Element): void {
    const copy = this.#doc.createElementNS(W, "w:r");
    const style = child(run, "rPr");
    if (style) {
      const mine = this.#doc.importNode(style, true) as Element;
      const place = (e: Element) => {
        const i = RUN_ORDER.indexOf(e.localName);
        return i < 0 ? RUN_ORDER.length : i;
      };
      mine.append(...[...mine.children].sort((a, b) => place(a) - place(b)));
      copy.append(mine);
    }
    into.append(copy);
    this.#run = { of: run, copy };
  }

  #add(node: Element): void {
    const run = this.#run as { copy: Element; text?: Element };
    run.copy.append(this.#doc.importNode(node, true));
    run.text = undefined;
  }
}
