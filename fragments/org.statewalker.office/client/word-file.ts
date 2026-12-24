// Saving a Word document edited on Extend's engine without losing what the engine does not keep.
//
// The engine writes a paragraph it changed from its own model, and its model has no place for much
// of what Word puts in one: formatting a paragraph takes its footnotes, comments, bookmarks, fields,
// section break and more out of the file. So its file is not the one saved. The person's edits are
// what differs between the engine's file and what the engine writes of the same document unedited,
// both when it leaves a paragraph alone (`exported`) and when it writes it anew (`rewritten`). Those
// go into the file on disk (`original`), on its own structure; all else stays as it is there.

import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const MATH = "http://schemas.openxmlformats.org/officeDocument/2006/math";

/** What a document would lose: shown to the person before the file is written. */
export type Kept =
  | "comment"
  | "note"
  | "field"
  | "bookmark"
  | "control"
  | "change"
  | "formula"
  | "section"
  | "break"
  | "symbol"
  | "shape"
  | "object"
  | "other";

/** What the engine writes of a document nobody edited. */
export interface Unedited {
  /** As it does it: what it did not touch is what it read. */
  exported: Uint8Array;
  /** With every paragraph and table written anew, as those it changed are. */
  rewritten: Uint8Array;
}

export interface MergedWord {
  bytes: Uint8Array;
  /** What could not be kept, without having been deleted by the person. */
  lost: Partial<Record<Kept, number>>;
}

/** The parts cannot be compared one to one. */
class Unlike extends Error {
  override message = "The document cannot be compared with the one edited";
}
type Texts = [original: string, exported: string, rewritten: string, edited: string];

export function mergeWord(
  original: Uint8Array,
  { exported, rewritten }: Unedited,
  edited: Uint8Array,
): MergedWord {
  const before = unzipSync(original);
  const base = unzipSync(exported);
  const anew = unzipSync(rewritten);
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
      const merged = mergePart(
        ...([bytes, was, anew[name] ?? was, is].map((b) => strFromU8(b)) as Texts),
      );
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

function mergePart(...[original, exported, rewritten, edited]: Texts) {
  const before = parse(original);
  const had = inventory(before.documentElement);
  const dropped: Count = new Map();
  let xml: string;
  let has: Count;
  try {
    const [o, b, a, n] = [before, parse(exported), parse(rewritten), parse(edited)].map(
      (d) => child(d.documentElement, "body") ?? d.documentElement,
    ) as [Element, Element, Element, Element];
    mergeBlocks(o, [b, a], n, dropped);
    if (!balanced(before.documentElement)) throw new Unlike();
    xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${xmlOf(before.documentElement)}`;
    has = inventory(parse(xml).documentElement);
  } catch (e) {
    if (!(e instanceof Unlike)) throw e;
    // the engine's own part, and what it left out is told
    dropped.clear();
    xml = edited;
    has = inventory(parse(xml).documentElement);
  }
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
  sym: "symbol",
  ruby: "symbol",
  object: "object",
  pict: "shape",
  drawing: "shape",
  altChunk: "other",
  subDoc: "other",
  permStart: "other",
  ptab: "other",
  contentPart: "other",
};
/** Counted whole: what is in one goes with it. */
const WHOLE = /^(object|pict|drawing|AlternateContent|ruby)$/;
function kindOf(e: Element): Kept | undefined {
  if (e.namespaceURI === MATH) return e.localName === "oMath" ? "formula" : undefined;
  if (e.localName === "AlternateContent") return "shape";
  if (e.namespaceURI !== W) return undefined;
  if (e.localName === "sectPr")
    return isW(e.parentElement as Element, "pPr") ? "section" : undefined;
  if (e.localName === "br")
    return /^(page|column)$/.test(attr(e, "type") ?? "") ? "break" : undefined;
  if (e.localName === "fldChar") return attr(e, "fldCharType") === "begin" ? "field" : undefined;
  // a mark in the properties (an inserted row, a paragraph's end) is formatting, not content
  if (/^(ins|del)$/.test(e.localName) && /Pr$/.test(e.parentElement?.localName ?? "")) return;
  return KINDS[e.localName];
}
function inventory(root: Element, count: Count = new Map()): Count {
  const kind = kindOf(root);
  if (kind) add(count, kind);
  if (!WHOLE.test(root.localName)) for (const e of root.children) inventory(e, count);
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

/** The same element in the engine's two unedited files: left alone, and written anew. */
type Was = [Element, Element];

/** Makes `o` (the original's container) say what `n` says, given what it was unedited. */
function mergeBlocks(o: Element, was: Was, n: Element, dropped: Count): void {
  const [os, bs, as, ns] = [o, ...was, n].map(blocksOf) as [
    Element[],
    Element[],
    Element[],
    Element[],
  ];
  for (const list of [bs, as])
    if (os.length !== list.length || os.some((e, i) => e.localName !== list[i]?.localName))
      throw new Unlike();
  const were = bs.map((b, i): Was => [b, as[i] as Element]);
  let last: Element | undefined;
  for (const gap of gapsOf(bs.map(xmlOf), ns.map(xmlOf))) {
    if (gap.from > 0) last = os[gap.from - 1];
    // a table is edited in place: its cells are containers
    const places = (list: Element[], from: number, to: number) =>
      list.flatMap((e, i) => (i >= from && i < to && e.localName !== "p" ? [i] : []));
    const [ot, nt] = [places(os, gap.from, gap.to), places(ns, gap.nowFrom, gap.nowTo)];
    const paired =
      ot.length === nt.length &&
      ot.every((at, i) => os[at]?.localName === ns[nt[i] ?? -1]?.localName);
    let [i, k] = [gap.from, gap.nowFrom];
    for (const stop of [
      ...(paired ? ot.map((at, x) => ({ i: at, k: nt[x] as number })) : []),
      { i: gap.to, k: gap.nowTo },
    ]) {
      last = replace(
        os.slice(i, stop.i),
        were.slice(i, stop.i),
        ns.slice(k, stop.k),
        last,
        o,
        dropped,
      );
      const [block, before, is] = [os[stop.i], were[stop.i], ns[stop.k]];
      if (stop.i < gap.to && block && before && is)
        last = isW(block, "tbl")
          ? mergeTable(block, before, is, dropped)
          : mergeSection(block, before, is);
      [i, k] = [stop.i + 1, stop.k + 1];
    }
  }
}

/** Puts `ns` where `os` are (after `last` when there are none), and returns the last one. */
function replace(
  os: Element[],
  were: Was[],
  ns: Element[],
  last: Element | undefined,
  container: Element,
  dropped: Count,
): Element | undefined {
  const paragraphs = [...os, ...ns].every((e) => e.localName === "p");
  const made =
    paragraphs && os.length && ns.length
      ? paragraphsOn(os, were, ns, dropped)
      : ns.map((e) => container.ownerDocument.importNode(e, true));
  // blocks taken out by the person: what they held went with them
  if (!ns.length) for (const e of os) inventory(e, dropped);
  const first = os[0];
  // a paragraph added at the end of a section is in it
  if (!first && last?.localName === "p") sectionsLast([last, ...made], [last]);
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

/** The body's last section: its properties, those the person changed. */
function mergeSection(o: Element, was: Was, n: Element): Element {
  const made = o.ownerDocument.importNode(o, false) as Element;
  made.append(...(propertiesOf(o, was, n)?.children ?? []));
  o.replaceWith(made);
  return made;
}

/** The engine's table (it writes all of one it changed anew), each row and cell that is still there
 * with the original's properties and content. */
function mergeTable(o: Element, was: Was, n: Element, dropped: Count): Element {
  const made = o.ownerDocument.importNode(n, true);
  const part = (e: Element, name: string) => [...e.children].filter((c) => isW(c, name));
  const both = (name: string) => was.map((t) => part(t, name)) as [Element[], Element[]];
  const [or, wr, nr] = [part(o, "tr"), both("tr"), part(made, "tr")];
  if (wr.some((rows) => rows.length !== or.length)) throw new Unlike();
  keepProperties(o, was, made);
  for (const [i, k] of pairs(or, wr[0], nr, dropped)) {
    const [from, to] = [or[i] as Element, nr[k] as Element];
    const rows = wr.map((r) => r[i]) as Was;
    keepProperties(from, rows, to);
    const [oc, wc, nc] = [part(from, "tc"), rows.map((r) => part(r, "tc")), part(to, "tc")];
    if (wc.some((cells) => cells.length !== oc.length)) throw new Unlike();
    for (const [x, y] of pairs(oc, wc[0] as Element[], nc, dropped)) {
      const [cell, into] = [oc[x] as Element, nc[y] as Element];
      const cells = wc.map((c) => c[x]) as Was;
      keepProperties(cell, cells, into);
      mergeBlocks(cell, cells, into, dropped);
      for (const e of [...into.children]) if (!isW(e, "tcPr")) e.remove();
      into.append(...[...cell.children].filter((e) => !isW(e, "tcPr")));
    }
  }
  o.replaceWith(made);
  return made;
}

/** Which of `bs` (rows, or cells) is which of `ns`, by their text; as many of them between two that
 * are the same are the same in order. One taken out by the person takes what it held with it. */
function pairs(os: Element[], bs: Element[], ns: Element[], dropped: Count): [number, number][] {
  const [was, now] = [bs, ns].map((list) => list.map((e) => e.textContent ?? "")) as [
    string[],
    string[],
  ];
  const found: [number, number][] = [];
  let [i, k] = [0, 0];
  for (const gap of [
    ...gapsOf(was, now),
    { from: was.length, to: was.length, nowFrom: now.length, nowTo: now.length },
  ]) {
    while (i < gap.from) found.push([i++, k++]);
    if (gap.to - gap.from === gap.nowTo - gap.nowFrom) while (i < gap.to) found.push([i++, k++]);
    else if (gap.nowTo === gap.nowFrom) {
      // beside one of the same text it may be the other that was taken out: what is gone is told
      const unsure = was[gap.from - 1] === was[gap.to - 1] || was[gap.from] === was[gap.to];
      if (!unsure) for (const e of os.slice(gap.from, gap.to)) inventory(e, dropped);
    }
    [i, k] = [gap.to, gap.nowTo];
  }
  return found;
}

// ---- properties --------------------------------------------------------------------------------

/** The order Word wants properties in; the engine writes some out of it. */
const ORDER: Record<string, string[]> = Object.fromEntries(
  Object.entries({
    rPr: "ins del moveFrom moveTo rStyle rFonts b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint noProof snapToGrid vanish webHidden color spacing w kern position sz szCs highlight u effect bdr shd fitText vertAlign rtl cs em lang eastAsianLayout specVanish oMath rPrChange",
    pPr: "pStyle keepNext keepLines pageBreakBefore framePr widowControl numPr suppressLineNumbers pBdr shd tabs suppressAutoHyphens kinsoku wordWrap overflowPunct topLinePunct autoSpaceDE autoSpaceDN bidi adjustRightInd snapToGrid spacing ind contextualSpacing mirrorIndents suppressOverlap jc textDirection textAlignment textboxTightWrap outlineLvl divId cnfStyle rPr sectPr pPrChange",
    tblPr:
      "tblStyle tblpPr tblOverlap bidiVisual tblStyleRowBandSize tblStyleColBandSize tblW jc tblCellSpacing tblInd tblBorders shd tblLayout tblCellMar tblLook tblCaption tblDescription tblPrChange",
    tcPr: "cnfStyle tcW gridSpan hMerge vMerge tcBorders shd noWrap tcMar textDirection tcFitText vAlign hideMark headers cellIns cellDel cellMerge tcPrChange",
    sectPr:
      "headerReference footerReference footnotePr endnotePr type pgSz pgMar paperSrc pgBorders lnNumType pgNumType cols formProt vAlign noEndnote titlePg textDirection bidi rtlGutter docGrid printerSettings sectPrChange",
  }).map(([name, order]) => [name, order.split(" ")]),
);

/** `o`'s properties with what the person changed in them: what `n` says otherwise than both of the
 * engine's unedited files. A property the engine does not know is in none of them, and stays. */
function propertiesOf(
  o: Element | undefined,
  was: (Element | undefined)[],
  n: Element | undefined,
): Element | undefined {
  const some = n ?? o;
  if (!some) return undefined;
  const doc = (o ?? some).ownerDocument;
  // the headers of a section share a name
  const keyed = (e: Element | undefined) => {
    const all = new Map<string, Element>();
    for (const c of e?.children ?? [])
      all.set(
        `${c.namespaceURI} ${c.localName} ${/Reference$/.test(c.localName) ? attr(c, "type") : ""}`,
        c,
      );
    return all;
  };
  const [mine, theirs] = [keyed(o), keyed(n)];
  const were = was.map(keyed);
  const said = (e: Element | undefined) => (e ? xmlOf(e) : "");
  const made = doc.createElementNS(W, `w:${some.localName}`);
  const kept: Element[] = [];
  for (const key of new Set([...mine.keys(), ...theirs.keys()])) {
    const [own, now] = [mine.get(key), theirs.get(key)];
    const before = were.map((w) => w.get(key));
    const e = before.some((b) => said(b) === said(now))
      ? own
      : (own ?? now)?.localName === "rPr"
        ? propertiesOf(own, before, now)
        : now;
    if (e) kept.push(doc.importNode(e, true) as Element);
  }
  const order = ORDER[some.localName] ?? [];
  const place = (e: Element) =>
    (order.indexOf(e.localName) + order.length + 1) % (order.length + 1);
  made.append(...kept.sort((a, b) => place(a) - place(b)));
  return kept.length ? made : undefined;
}

/** Gives `made` (the engine's table, row or cell) the original's properties and grid, as edited. */
function keepProperties(o: Element, was: Was, made: Element): void {
  const names = [o, made].flatMap((e) =>
    [...e.children].flatMap((c) =>
      /^tbl(Pr|PrEx|Grid)$|^t[rc]Pr$/.test(c.localName) ? [c.localName] : [],
    ),
  );
  for (const name of [...new Set(names)].reverse()) {
    const now = child(made, name);
    const before = was.map((e) => child(e, name));
    const own = child(o, name);
    const same = before.some((b) => (b ? xmlOf(b) : "") === (now ? xmlOf(now) : ""));
    const e = same ? own : name === "tblGrid" ? now : propertiesOf(own, before, now);
    const copy = e && made.ownerDocument.importNode(e, true);
    now?.remove();
    if (copy) made.prepend(copy);
  }
  // the grid comes after the properties
  const [properties, grid] = [child(made, "tblPr"), child(made, "tblGrid")];
  if (properties && grid) properties.after(grid);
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
        for (const char of node.textContent ?? "")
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

/** What ends something before it, when it is met: text typed there comes after it. */
const closes = (t: Token) =>
  t.type === "close" ||
  (t.type === "mark" &&
    (/^(commentRangeEnd|bookmarkEnd|commentReference|footnoteReference|endnoteReference)$/.test(
      t.node.localName,
    ) ||
      t.node.namespaceURI === MATH ||
      (isW(t.node, "fldChar") && attr(t.node, "fldCharType") === "end")));

const listOf = (paragraphs: Element[]) => paragraphs.flatMap(tokensOf).filter(isChar);

/** The paragraphs `ns` on the structure of `os`: the text and its formatting are `ns`', the marks
 * and the wrappers `os`'. `were` are `os` as the engine writes them unedited. */
function paragraphsOn(os: Element[], were: Was[], ns: Element[], dropped: Count): Element[] {
  const doc = (os[0] as Element).ownerDocument;
  const tokens = os.flatMap(tokensOf);
  const old = tokens.filter(isChar);
  const before = [0, 1].map((x) => sameIn(old, listOf(were.map((w) => w[x] as Element))));
  const { kept, typed, unseen } = compare(tokens, old, before[1] as Same, ns);
  const wereOf = (t: Char) => before.map((b) => b.of.get(t));
  const gone = emptied(tokens, kept, typed, unseen, dropped);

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
  // the runs made of an original run and the engine's: one for all their characters
  const runs = new Map<Element, Map<Element, Element>>();
  const runOf = (from: Element, was: (Char | undefined)[], now: Element) => {
    const made = runs.get(from) ?? new Map<Element, Element>();
    runs.set(from, made);
    let run = made.get(now);
    if (!run) {
      run = doc.createElementNS(W, "w:r");
      const style = propertiesOf(
        child(from, "rPr"),
        was.flatMap((t) => (t?.type === "char" ? [child(t.run, "rPr")] : [])),
        child(now, "rPr"),
      );
      if (style) run.append(style);
      made.set(now, run);
    }
    return run;
  };
  const write = (t: Char, from?: Char) => {
    const was = from ? wereOf(from) : [];
    if (t.type === "end") {
      const own = from?.type === "end" ? child(from.paragraph, "pPr") : undefined;
      const styles = was.flatMap((w) => (w?.type === "end" ? [child(w.paragraph, "pPr")] : []));
      const now = child(t.paragraph, "pPr");
      out.end(from ? propertiesOf(own, styles, now) : now);
      return;
    }
    if (from?.type !== "char") return out.char(t.char, t.node, t.run, linkOf(t));
    // a picture may have been changed; what else is one character is the original's
    const changed =
      t.char === PICTURE && !was.some((w) => w?.type === "char" && drawingOf(w) === drawingOf(t));
    out.char(
      t.char,
      changed ? pictureOf(from.node, t.node) : from.node,
      runOf(from.run, was, t.run),
      linkOf(t),
    );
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
      else if (unseen.has(t) && !gone.has(t) && t.type === "char")
        out.char(t.char, t.node, t.run, undefined);
      at++;
    }
    x = next + 1;
  }
  return sectionsLast(out.paragraphs, os);
}

/** A section break is on the last of the paragraphs its own was made into. */
function sectionsLast(made: Element[], os: Element[]): Element[] {
  const only = os.at(-1);
  const last = made.at(-1);
  if (!only || !last || !child(only, "pPr")?.getElementsByTagNameNS(W, "sectPr").length)
    return made;
  const holders = made.filter((p) => {
    const style = child(p, "pPr");
    return style && child(style, "sectPr");
  });
  const from = holders.at(-1);
  const earlier = os.slice(0, -1).filter((p) => {
    const style = child(p, "pPr");
    return style && child(style, "sectPr");
  }).length;
  if (!from || from === last || holders.length <= earlier) return made;
  const section = child(child(from, "pPr") as Element, "sectPr") as Element;
  let style = child(last, "pPr");
  if (!style) {
    style = last.ownerDocument.createElementNS(W, "w:pPr");
    last.prepend(style);
  }
  const change = child(style, "pPrChange");
  if (change) change.before(section);
  else style.append(section);
  return made;
}

/** A drawing as text, without the numbers the engine gives anew. */
const drawingOf = (t: Extract<Char, { type: "char" }>) => xmlOf(t.node).replace(/ id="\d+"/g, "");

/** The parts of a drawing by name, wherever they are in it. */
const partOf = (e: Element, name: string) => e.getElementsByTagNameNS("*", name)[0];
/** Half a pixel, in a drawing's units: the engine rounds a size it writes. */
const ROUNDED = 9525 / 2;

/**
 * A picture as edited. The engine writes one anew without its crop, outline or effects, also when
 * only the text around it changed; so the original is kept, with the size, the place and the
 * description that are different now. Another image, or another way to place it, is the new drawing.
 */
function pictureOf(own: Element, now: Element): Element {
  const [image, other] = [partOf(own, "blip"), partOf(now, "blip")].map((b) =>
    b?.getAttributeNS(R, "embed"),
  );
  const kind = (e: Element) => (partOf(e, "inline") ? "inline" : "anchor");
  if (!image || image !== other || own.localName !== "drawing" || kind(own) !== kind(now))
    return now;
  const kept = own.cloneNode(true) as Element;
  const size = (e: Element | undefined, side: string) =>
    Number(e?.getAttribute(side) ?? Number.NaN);
  const [extent, asked] = [partOf(kept, "extent"), partOf(now, "extent")];
  const resized = ["cx", "cy"].some(
    (side) => Math.abs(size(extent, side) - size(asked, side)) > ROUNDED,
  );
  if (resized && extent && asked) {
    const inner = partOf(partOf(kept, "spPr") ?? kept, "ext");
    for (const side of ["cx", "cy"])
      for (const e of [extent, inner]) e?.setAttribute(side, asked.getAttribute(side) ?? "");
  }
  for (const name of ["positionH", "positionV"]) {
    const [place, moved] = [partOf(kept, name), partOf(now, name)];
    const [from, to] = [place, moved].map((e) => e && partOf(e, "posOffset")?.textContent);
    if (place && moved && from && to && Math.abs(Number(from) - Number(to)) > ROUNDED)
      place.replaceWith(kept.ownerDocument.importNode(moved, true));
  }
  const [about, said] = [partOf(kept, "docPr"), partOf(now, "docPr")?.getAttribute("descr")];
  if (said) about?.setAttribute("descr", said);
  return kept;
}

interface Same {
  /** The original's characters, and the same ones there. */
  of: Map<Char, Char>;
  /** What is there and not in the original, by the place before which it is. */
  more: Map<number, Char[]>;
}
function sameIn(old: Char[], list: Char[]): Same {
  const of = new Map<Char, Char>();
  const more = new Map<number, Char[]>();
  let [i, k] = [0, 0];
  for (const gap of [
    ...gapsOf(old.map(charOf), list.map(charOf)),
    { from: old.length, to: old.length, nowFrom: list.length, nowTo: list.length },
  ]) {
    while (i < gap.from) of.set(old[i++] as Char, list[k++] as Char);
    if (gap.nowTo > gap.nowFrom) more.set(gap.to, list.slice(gap.nowFrom, gap.nowTo));
    [i, k] = [gap.to, gap.nowTo];
  }
  return { of, more };
}

/** Which of the original's characters are still there, and what is typed before each. What the
 * engine leaves out of a paragraph it writes anew (`unseen`) was not deleted by the person, and what
 * it writes there for a mark (a symbol, a note's number, a formula's text) was not typed. */
function compare(tokens: Token[], old: Char[], anew: Same, ns: Element[]) {
  const unseen = new Set(old.filter((t) => !anew.of.has(t)));
  // the marks before each character, and the engine's text for them
  const drawn = new Map<number, string[]>();
  const has = (mark: Element) =>
    ns.some((p) => {
      const all = [...p.getElementsByTagNameNS(mark.namespaceURI, mark.localName)];
      return all.some((e) => xmlOf(e) === xmlOf(mark));
    });
  let at = 0;
  let marks: Element[] = [];
  for (const t of tokens) {
    if (t.type === "mark") marks.push(t.node);
    if (!isChar(t)) continue;
    const symbols = marks.filter((m) => kindOf(m) === "symbol" || kindOf(m) === "other");
    const own = [...marks.filter((m) => !symbols.includes(m) && !has(m)).map(drawnAs)];
    const written = anew.more.get(at);
    if (written && !symbols.some(has)) own.unshift(written.map(charOf).join(""));
    const texts = own.filter((s) => s);
    if (texts.length) drawn.set(at, texts);
    marks = [];
    at++;
  }

  // the original with that text in it
  const whole: { char: string; of?: Char; group?: object }[] = [];
  old.forEach((of, i) => {
    for (const text of drawn.get(i) ?? []) {
      const group = {};
      for (const char of text) whole.push({ char, group });
    }
    whole.push({ char: charOf(of), of });
  });
  const now = listOf(ns);
  const kept = new Map<Char, Char>();
  const typed = new Map<number, Char[]>();
  const found = new Map<number, number>();
  let [i, k] = [0, 0];
  for (const gap of [
    ...gapsOf(
      whole.map((w) => w.char),
      now.map(charOf),
    ),
    { from: whole.length, to: whole.length, nowFrom: now.length, nowTo: now.length },
  ]) {
    while (i < gap.from) found.set(k++, i++);
    [i, k] = [gap.to, gap.nowTo];
  }
  // text of the engine's is all there, or it is the person's
  const sizes = new Map<object, number>();
  for (const x of found.values()) {
    const group = whole[x]?.group;
    if (group) sizes.set(group, (sizes.get(group) ?? 0) + 1);
  }
  const full = (group: object) =>
    sizes.get(group) === whole.filter((w) => w.group === group).length;
  let before = 0;
  let waiting: Char[] = [];
  now.forEach((t, y) => {
    const w = whole[found.get(y) ?? -1];
    if (w?.of) {
      const place = old.indexOf(w.of, before);
      if (waiting.length) typed.set(place, waiting);
      waiting = [];
      kept.set(w.of, t);
      before = place + 1;
    } else if (!w?.group || !full(w.group)) waiting.push(t);
  });
  if (waiting.length) typed.set(old.length, waiting);
  return { kept, typed, unseen };
}

/** What the engine draws for a mark, and takes for text once it is typed beside. */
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
  unseen: Set<Char>,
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
  // what the person took out: a break, a picture
  const chars = tokens.filter(isChar);
  for (const t of chars) {
    const kind = t.type === "char" && !kept.has(t) && !unseen.has(t) && kindOf(t.node);
    if (kind) add(dropped, kind);
  }
  // a note, a formula or a shape in the middle of deleted text
  const away = (t: Char | undefined) => !!t && !kept.has(t) && !unseen.has(t);
  let at = 0;
  tokens.forEach((t, i) => {
    if (isChar(t)) {
      at++;
      if (!unseen.has(t) || t.type === "end" || !away(chars[at - 2]) || !away(chars[at])) return;
      gone.add(t);
      const kind = kindOf(t.node);
      if (kind) add(dropped, kind);
      return;
    }
    const alone =
      t.type === "mark" &&
      (t.node.namespaceURI === MATH ||
        /noteReference$/.test(t.node.localName) ||
        kindOf(t.node) === "symbol");
    if (alone && away(chars[at - 1]) && away(chars[at]) && !typed.has(at)) drop(i, i);
  });
  return gone;
}

// ---- writing paragraphs ------------------------------------------------------------------------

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
    const ordered = propertiesOf(style, [undefined], undefined);
    if (ordered) copy.append(ordered);
    into.append(copy);
    this.#run = { of: run, copy };
  }

  #add(node: Element): void {
    const run = this.#run as { copy: Element; text?: Element };
    run.copy.append(this.#doc.importNode(node, true));
    run.text = undefined;
  }
}
