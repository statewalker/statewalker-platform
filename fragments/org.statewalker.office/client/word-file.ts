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
  | "picture"
  | "object"
  | "binding"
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
        [bytes, was, anew[name] ?? was, is].map((b) => strFromU8(b)) as Texts,
        [base, anew, now].map((parts) => imagesOf(parts, name)) as Images,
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

/** The image a drawing shows, by its number in the part: the engine numbers those it writes anew. */
type ImageOf = (id: string) => string;
/** Of the engine's two unedited files, and of the edited one. */
type Images = [ImageOf, ImageOf, ImageOf];
function imagesOf(parts: Record<string, Uint8Array>, name: string): ImageOf {
  const file = parts[name.replace(/([^/]+)$/, "_rels/$1.rels")];
  const targets = new Map(
    file &&
      [...parse(strFromU8(file)).getElementsByTagName("Relationship")].map((e) => [
        e.getAttribute("Id"),
        e.getAttribute("Target") ?? "",
      ]),
  );
  const known = new Map<string, string>();
  return (id) => {
    const target = targets.get(id) ?? id;
    const bytes = parts[target.startsWith("/") ? target.slice(1) : `word/${target}`];
    const image = known.get(id) ?? (bytes ? strFromU8(bytes, true) : target);
    known.set(id, image);
    return image;
  };
}

/** What a merge goes by, and what it finds that the person deleted. */
interface Merging {
  dropped: Count;
  images: Images;
  /** The original's drawings written in a paragraph made anew, by their copy there. */
  copies: Map<Element, Element>;
}

function mergePart([original, exported, rewritten, edited]: Texts, images: Images) {
  const before = parse(original);
  const had = inventory(before.documentElement);
  const bound = boundTexts(before);
  const dropped: Count = new Map();
  let xml: string;
  let has: Count;
  try {
    const [o, b, a, n] = [before, parse(exported), parse(rewritten), parse(edited)].map(
      (d) => child(d.documentElement, "body") ?? d.documentElement,
    ) as [Element, Element, Element, Element];
    const merging: Merging = { dropped, images, copies: new Map() };
    const drawings = drawingsIn(o, a);
    mergeBlocks(o, [b, a], n, merging);
    movedDrawings(o, drawings, merging);
    if (!balanced(before.documentElement)) throw new Unlike();
    unbind(before, bound);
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

/** The content controls that show a value kept elsewhere in the file, with that value's address. */
const boundOf = (doc: Document) =>
  [...doc.getElementsByTagName("*")].flatMap((binding) => {
    const control = binding.localName === "dataBinding" && binding.parentElement?.parentElement;
    return control && isW(control, "sdt") ? [{ binding, control }] : [];
  });
const boundTexts = (doc: Document) =>
  new Set(boundOf(doc).map(({ binding, control }) => xmlOf(binding) + control.textContent));
/** Word shows the value kept elsewhere instead of the text of a bound control: one with another
 * text now is bound no more, or the edit would be gone in Word. */
function unbind(doc: Document, texts: Set<string>): void {
  for (const { binding, control } of boundOf(doc))
    if (!texts.has(xmlOf(binding) + control.textContent)) binding.remove();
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
  if (isW(e, "drawing") && isPicture(e)) return "picture";
  if (e.localName === "dataBinding") return "binding";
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
function mergeBlocks(o: Element, was: Was, n: Element, merging: Merging): void {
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
        merging,
      );
      const [block, before, is] = [os[stop.i], were[stop.i], ns[stop.k]];
      if (stop.i < gap.to && block && before && is)
        last = isW(block, "tbl")
          ? mergeTable(block, before, is, merging)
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
  merging: Merging,
): Element | undefined {
  const paragraphs = [...os, ...ns].every((e) => e.localName === "p");
  const made: Made[] =
    paragraphs && os.length && ns.length
      ? paragraphsOn(os, were, ns, merging)
      : ns.map((e) => ({ paragraph: container.ownerDocument.importNode(e, true) }));
  // blocks taken out by the person: what they held went with them
  if (!ns.length) for (const e of os) inventory(e, merging.dropped);
  // each where the original's own one is, in the same control or out of it
  let waiting: Element[] = [];
  let placed: Element | undefined;
  for (const { paragraph, of } of made) {
    waiting.push(paragraph);
    if (!of) continue;
    of.before(...waiting);
    placed = paragraph;
    waiting = [];
  }
  const first = os[0];
  if (waiting.length) {
    // a paragraph added at the end of a section is in it
    if (!first && last?.localName === "p") sectionsLast([last, ...waiting], [last]);
    if (placed) placed.after(...waiting);
    else if (first) first.before(...waiting);
    else if (last) last.after(...waiting);
    else container.prepend(...waiting);
  }
  for (const e of os) {
    const parent = e.parentElement;
    e.remove();
    // a wrapper left with nothing in it is no document
    if (parent && isW(parent, "sdtContent") && !parent.children.length)
      parent.parentElement?.remove();
  }
  return made.at(-1)?.paragraph ?? last;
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
function mergeTable(o: Element, was: Was, n: Element, merging: Merging): Element {
  const made = o.ownerDocument.importNode(n, true);
  const part = (e: Element, name: string) => [...e.children].filter((c) => isW(c, name));
  const both = (name: string) => was.map((t) => part(t, name)) as [Element[], Element[]];
  const [or, wr, nr] = [part(o, "tr"), both("tr"), part(made, "tr")];
  if (wr.some((rows) => rows.length !== or.length)) throw new Unlike();
  keepProperties(o, was, made);
  for (const [i, k] of pairs(or, wr[0], nr, merging.dropped)) {
    const [from, to] = [or[i] as Element, nr[k] as Element];
    const rows = wr.map((r) => r[i]) as Was;
    keepProperties(from, rows, to);
    const [oc, wc, nc] = [part(from, "tc"), rows.map((r) => part(r, "tc")), part(to, "tc")];
    if (wc.some((cells) => cells.length !== oc.length)) throw new Unlike();
    for (const [x, y] of pairs(oc, wc[0] as Element[], nc, merging.dropped)) {
      const [cell, into] = [oc[x] as Element, nc[y] as Element];
      const cells = wc.map((c) => c[x]) as Was;
      keepProperties(cell, cells, into);
      mergeBlocks(cell, cells, into, merging);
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
  /** Too long, and too unlike, to be compared: something in it may be in both all the same. */
  cut?: boolean;
}

/** The most pairs compared one by one. */
const PAIRS = 4_000_000;

/** The runs of `a` that `b` has otherwise, in order; what is between them is in both. */
export function gapsOf<T>(a: ArrayLike<T>, b: ArrayLike<T>): Gap[] {
  const ids = new Map<T, number>();
  const numbered = (list: ArrayLike<T>) =>
    Array.from(list, (item) => {
      const id = ids.get(item) ?? ids.size;
      ids.set(item, id);
      return id;
    });
  return gapsIn(numbered(a), numbered(b), { from: 0, to: a.length, nowFrom: 0, nowTo: b.length });
}

/** How many in a row are looked for as a landmark, one after the other. */
const LANDMARKS = [12, 4, 1];

function gapsIn(a: number[], b: number[], { from, to, nowFrom, nowTo }: Gap, tried = 0): Gap[] {
  while (from < to && nowFrom < nowTo && a[from] === b[nowFrom])
    [from, nowFrom] = [from + 1, nowFrom + 1];
  while (to > from && nowTo > nowFrom && a[to - 1] === b[nowTo - 1])
    [to, nowTo] = [to - 1, nowTo - 1];
  const [rows, columns] = [to - from, nowTo - nowFrom];
  if (!rows && !columns) return [];
  const gap: Gap = { from, to, nowFrom, nowTo };
  if (!rows || !columns) return [gap];
  if (rows * columns <= PAIRS) return shortest(a, b, gap);
  const size = LANDMARKS[tried];
  if (!size) return [{ ...gap, cut: true }];
  // what is in both only once is the same there: only what lies between two of them is compared
  const gaps: Gap[] = [];
  let [i, k] = [from, nowFrom];
  for (const [x, y] of [...landmarks(a, b, gap, size), [to, nowTo] as const]) {
    gaps.push(...gapsIn(a, b, { from: i, to: x, nowFrom: k, nowTo: y }, tried + 1));
    [i, k] = [x + 1, y + 1];
  }
  return gaps;
}

/** The places of the runs of `size` that are once in each part, in the same order in both. */
function landmarks(a: number[], b: number[], gap: Gap, size: number): [number, number][] {
  const once = (list: number[], from: number, to: number) => {
    const places = new Map<string, number>();
    for (let i = from; i + size <= to; i++) {
      const key = list.slice(i, i + size).join();
      places.set(key, places.has(key) ? -1 : i);
    }
    return places;
  };
  const there = once(b, gap.nowFrom, gap.nowTo);
  const both: [number, number][] = [];
  for (const [key, i] of once(a, gap.from, gap.to)) {
    const k = there.get(key) ?? -1;
    if (i >= 0 && k >= 0) both.push([i, k]);
  }
  both.sort((x, y) => x[0] - y[0]);
  // the longest series that goes up in both
  const ends: number[] = [];
  const previous: number[] = [];
  both.forEach(([, k], x) => {
    let [low, high] = [0, ends.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((both[ends[middle] as number]?.[1] as number) < k) low = middle + 1;
      else high = middle;
    }
    previous[x] = low ? (ends[low - 1] as number) : -1;
    ends[low] = x;
  });
  const series: [number, number][] = [];
  for (let x = ends.at(-1) ?? -1; x >= 0; x = previous[x] as number)
    series.push(both[x] as [number, number]);
  return series.reverse();
}

/** The gaps around the longest common part of two. */
function shortest(a: number[], b: number[], within: Gap): Gap[] {
  const { from: start, nowFrom } = within;
  const [rows, columns] = [within.to - start, within.nowTo - nowFrom];
  const width = columns + 1;
  const best = new Uint32Array((rows + 1) * width);
  for (let i = rows - 1; i >= 0; i--)
    for (let j = columns - 1; j >= 0; j--)
      best[i * width + j] =
        a[start + i] === b[nowFrom + j]
          ? (best[(i + 1) * width + j + 1] as number) + 1
          : Math.max(best[(i + 1) * width + j] as number, best[i * width + j + 1] as number);
  const gaps: Gap[] = [];
  let [i, j] = [0, 0];
  let gap: Gap | undefined;
  while (i < rows || j < columns) {
    if (i < rows && j < columns && a[start + i] === b[nowFrom + j]) {
      gap = undefined;
      i++;
      j++;
      continue;
    }
    if (!gap) {
      gap = { from: start + i, to: start + i, nowFrom: nowFrom + j, nowTo: nowFrom + j };
      gaps.push(gap);
    }
    const down = i < rows ? (best[(i + 1) * width + j] as number) : -1;
    const right = j < columns ? (best[i * width + j + 1] as number) : -1;
    if (down >= right) gap.to = start + ++i;
    else gap.nowTo = nowFrom + ++j;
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

/** The content control around each character (the inner one), and what each is known by. */
interface Controls {
  around: Map<Char, Element>;
  byKey: Map<string, Element>;
  keys: Map<Element, string>;
}
function controlsOf(tokens: Token[]): Controls {
  const controls: Controls = { around: new Map(), byKey: new Map(), keys: new Map() };
  const open: Element[] = [];
  for (const t of tokens) {
    if (isChar(t)) {
      const control = open.at(-1);
      if (control) controls.around.set(t, control);
    } else if (t.type !== "mark" && isW(t.wrapper, "sdt")) {
      if (t.type === "close") open.pop();
      else {
        open.push(t.wrapper);
        const said = (name: string) => {
          const e = child(child(t.wrapper, "sdtPr") ?? t.wrapper, name);
          return e && attr(e, "val");
        };
        // without a number: by its names, and which one of those it is
        const name = said("id") ?? `${said("tag") ?? ""} ${said("alias") ?? ""}`;
        let key = name;
        for (let n = 2; controls.byKey.has(key); n++) key = `${name} ${n}`;
        controls.byKey.set(key, t.wrapper);
        controls.keys.set(t.wrapper, key);
      }
    }
  }
  return controls;
}

const listOf = (paragraphs: Element[]) => paragraphs.flatMap(tokensOf).filter(isChar);

/** A paragraph as merged, and the original's that it is, if it is one. */
interface Made {
  paragraph: Element;
  of?: Element;
}

/** The paragraphs `ns` on the structure of `os`: the text and its formatting are `ns`', the marks
 * and the wrappers `os`'. `were` are `os` as the engine writes them unedited. */
function paragraphsOn(
  os: Element[],
  were: Was[],
  ns: Element[],
  { dropped, images, copies }: Merging,
): Made[] {
  const doc = (os[0] as Element).ownerDocument;
  const tokens = os.flatMap(tokensOf);
  const old = tokens.filter(isChar);
  const before = [0, 1].map((x) => sameIn(old, listOf(were.map((w) => w[x] as Element))));
  const known = controlsOf(were.flatMap((w) => tokensOf(w[1])));
  const compared = compare(tokens, old, before[1] as Same, ns);
  const { kept, typed, moved, filled } = compared;
  const wereOf = (t: Char) => before.map((b) => b.of.get(t));
  const gone = emptied(tokens, compared, known, dropped);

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

  const out = new Writer(doc, filled.styles);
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
      out.end(
        from ? propertiesOf(own, styles, now) : now,
        from?.type === "end" ? from.paragraph : undefined,
      );
      return;
    }
    if (from?.type !== "char") {
      out.char(t.char, t.node, t.run, linkOf(t));
      return;
    }
    // a picture may have been changed; what else is one character is the original's
    const drawn = was.map((w, x) =>
      w?.type === "char" ? drawingOf(w.node, images[x] as ImageOf) : undefined,
    );
    const is = t.char === PICTURE ? drawingOf(t.node, images[2]) : undefined;
    const changed = is && !drawn.some((d) => d?.xml === is.xml);
    // the engine's unedited drawing of the same image: what differs from it is the person's
    const same = was.find((_, x) => is?.image !== undefined && drawn[x]?.image === is.image);
    const node = changed
      ? pictureOf(from.node, same?.type === "char" ? same.node : undefined, t.node)
      : from.node;
    const copy = out.char(t.char, node, runOf(from.run, was, t.run), linkOf(t));
    if (copy && node !== t.node) copies.set(copy, from.node);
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
      if (y === place) for (const c of add) write(c, moved.get(c));
      for (const c of filled.before.get(t) ?? []) write(c, moved.get(c));
      if (!gone.has(t)) out.token(t);
      for (const c of filled.after.get(t) ?? []) write(c, moved.get(c));
    });
    if (place === between.length) for (const c of add) write(c, moved.get(c));
    const t = tokens[next] as Char | undefined;
    if (t) {
      const n = kept.get(t);
      if (n) write(n, t);
      else if (compared.unseen.has(t) && !gone.has(t) && t.type === "char") {
        const copy = out.char(t.char, t.node, t.run, undefined);
        if (copy) copies.set(copy, t.node);
      }
      at++;
    }
    x = next + 1;
  }
  sectionsLast(
    out.made.map((m) => m.paragraph),
    os,
  );
  return out.made;
}

/** A section break is on the last of the paragraphs its own was made into. */
function sectionsLast(made: Element[], os: Element[]): void {
  const only = os.at(-1);
  const last = made.at(-1);
  if (!only || !last || !child(only, "pPr")?.getElementsByTagNameNS(W, "sectPr").length) return;
  const holders = made.filter((p) => {
    const style = child(p, "pPr");
    return style && child(style, "sectPr");
  });
  const from = holders.at(-1);
  const earlier = os.slice(0, -1).filter((p) => {
    const style = child(p, "pPr");
    return style && child(style, "sectPr");
  }).length;
  if (!from || from === last || holders.length <= earlier) return;
  const section = child(child(from, "pPr") as Element, "sectPr") as Element;
  let style = child(last, "pPr");
  if (!style) {
    style = last.ownerDocument.createElementNS(W, "w:pPr");
    last.prepend(style);
  }
  const change = child(style, "pPrChange");
  if (change) change.before(section);
  else style.append(section);
}

/** A drawing as text, without the numbers and the names the engine gives anew, and its image. */
function drawingOf(node: Element, imageOf: ImageOf): { xml: string; image?: string } {
  const id = partOf(node, "blip")?.getAttributeNS(R, "embed");
  const image = id ? imageOf(id) : undefined;
  const xml = xmlOf(node).replace(/ (id|name|r:embed)="[^"]*"/g, "");
  return { xml: `${xml}${image ?? ""}`, image };
}

/** The parts of a drawing by name, wherever they are in it. */
const partOf = (e: Element, name: string) => e.getElementsByTagNameNS("*", name)[0];
/** Whether a drawing is an image, and not a shape, which may have text in it. */
const isPicture = (e: Element) => !!partOf(e, "blip") && !partOf(e, "wsp") && !partOf(e, "wgp");
/** The original's drawings (shapes and objects too), and what the engine writes for each. */
function drawingsIn(o: Element, was: Element, found = new Map<Element, Element>()) {
  const pair = (os: Element[], bs: Element[], each: (a: Element, b: Element) => void) => {
    if (os.length === bs.length) os.forEach((e, i) => void each(e, bs[i] as Element));
  };
  const part = (e: Element, name: string) => [...e.children].filter((c) => isW(c, name));
  pair(blocksOf(o), blocksOf(was), (e, b) => {
    if (isW(e, "tbl"))
      pair(part(e, "tr"), part(b, "tr"), (row, r) =>
        pair(part(row, "tc"), part(r, "tc"), (cell, c) => drawingsIn(cell, c, found)),
      );
    const own = listOf([e]);
    if (!own.some((t) => charOf(t) === PICTURE)) return;
    for (const [t, w] of sameIn(own, listOf([b])).of)
      if (t.type === "char" && w.type === "char" && t.char === PICTURE) found.set(t.node, w.node);
  });
  return found;
}

/** Puts the original's drawings back where the person moved them: at another place the engine
 * writes one as a new picture, of the same image as it writes for the original. */
function movedDrawings(
  o: Element,
  drawings: Map<Element, Element>,
  { dropped, images, copies }: Merging,
): void {
  const there = new Set(copies.values());
  const missing = [...drawings].filter(([own]) => !there.has(own) && !o.contains(own));
  if (!missing.length) return;
  const imageOf = (e: Element, x: 1 | 2) => drawingOf(e, images[x]).image;
  for (const now of [...o.getElementsByTagNameNS(W, "drawing")]) {
    if (drawings.has(now) || copies.has(now) || !isPicture(now)) continue;
    const image = imageOf(now, 2);
    const at = missing.findIndex(([, was]) => image !== undefined && imageOf(was, 1) === image);
    const [own, was] = missing[at] ?? [];
    if (!own || !was) continue;
    missing.splice(at, 1);
    now.replaceWith(o.ownerDocument.importNode(pictureOf(own, was, now), true));
    // it was counted where it is no more
    const kind = kindOf(own);
    if (kind && dropped.get(kind)) add(dropped, kind, -1);
  }
}

/** Half a pixel, in a drawing's units: the engine rounds a size it writes. */
const ROUNDED = 9525 / 2;

/**
 * A picture as edited. The engine writes one anew without its crop, outline or effects, also when
 * only the text around it changed, and a shape as an image of it; so the original is kept, with the
 * size, the place and the description that are different now. Another image, or another way to place
 * it, is the new drawing. `was`: the engine's unedited one, of the same image.
 */
function pictureOf(own: Element, was: Element | undefined, now: Element): Element {
  const kind = (e: Element) => (partOf(e, "inline") ? "inline" : "anchor");
  if (!was) return now;
  if (isW(own, "drawing") && isPicture(own) && kind(was) !== kind(now)) return now;
  const kept = own.cloneNode(true) as Element;
  const size = (e: Element | undefined, side: string) =>
    Number(e?.getAttribute(side) ?? Number.NaN);
  const [extent, asked] = [partOf(kept, "extent"), partOf(now, "extent")];
  const resized = ["cx", "cy"].some(
    (side) => Math.abs(size(partOf(was, "extent"), side) - size(asked, side)) > ROUNDED,
  );
  if (resized && extent && asked) {
    const inner = partOf(partOf(kept, "spPr") ?? kept, "ext");
    for (const side of ["cx", "cy"])
      for (const e of [extent, inner]) e?.setAttribute(side, asked.getAttribute(side) ?? "");
  }
  for (const name of ["positionH", "positionV"]) {
    const [place, moved] = [partOf(kept, name), partOf(now, name)];
    const [from, to] = [partOf(was, name), moved].map(
      (e) => e && partOf(e, "posOffset")?.textContent,
    );
    if (place && moved && from && to && Math.abs(Number(from) - Number(to)) > ROUNDED)
      place.replaceWith(kept.ownerDocument.importNode(moved, true));
  }
  const [about, said] = [partOf(kept, "docPr"), partOf(now, "docPr")?.getAttribute("descr")];
  if (said && said !== partOf(was, "docPr")?.getAttribute("descr"))
    about?.setAttribute("descr", said);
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
  const gaps = gapsOf(old.map(charOf), list.map(charOf));
  if (gaps.some((gap) => gap.cut)) throw new Unlike();
  for (const gap of [
    ...gaps,
    { from: old.length, to: old.length, nowFrom: list.length, nowTo: list.length },
  ]) {
    while (i < gap.from) of.set(old[i++] as Char, list[k++] as Char);
    if (gap.nowTo > gap.nowFrom) more.set(gap.to, list.slice(gap.nowFrom, gap.nowTo));
    [i, k] = [gap.to, gap.nowTo];
  }
  return { of, more };
}

interface Compared {
  /** The original's characters that are still there, as the engine has them. */
  kept: Map<Char, Char>;
  /** What is typed, by the place in the original's characters before which it is. */
  typed: Map<number, Char[]>;
  /** The original's breaks that are among what is typed. */
  moved: Map<Char, Char>;
  unseen: Set<Char>;
  /** The notes whose marks the engine has: they are there, whatever became of the text around. */
  present: Set<Element>;
  filled: Filled;
  /** Too unlike: what seems deleted may not be. */
  cut: boolean;
}
/** The content controls that both have: what is typed at their edges, inside or before them, and
 * the properties of those with another value. */
interface Filled {
  controls: Set<Element>;
  before: Map<Token, Char[]>;
  after: Map<Token, Char[]>;
  styles: Map<Element, Element>;
}

/** Which of the original's characters are still there, and what is typed before each. What the
 * engine leaves out of a paragraph it writes anew (`unseen`) was not deleted by the person, and what
 * it writes there for a mark (a symbol, a note's number, a formula's text) was not typed. */
function compare(tokens: Token[], old: Char[], anew: Same, ns: Element[]): Compared {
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

  const isNote = (e: Element) => /^(footnote|endnote)Reference$/.test(e.localName);
  const noteOf = (e: Element) => `${e.localName} ${attr(e, "id")}`;
  const notes = new Set(
    ns.flatMap((p) => [...p.getElementsByTagNameNS(W, "*")].filter(isNote).map(noteOf)),
  );
  const present = new Set(
    tokens.flatMap((t) =>
      t.type === "mark" && isNote(t.node) && notes.has(noteOf(t.node)) ? [t.node] : [],
    ),
  );

  // the original with that text in it
  const mine = controlsOf(tokens);
  const tokensNow = ns.flatMap(tokensOf);
  const theirs = controlsOf(tokensNow);
  /** The original's control that is the one around a character, where both have it. */
  const sharedBy = (controls: Controls, other: Controls, t: Char) => {
    const key = controls.keys.get(controls.around.get(t) as Element);
    return key !== undefined && other.byKey.has(key) ? key : undefined;
  };
  const textIn = (controls: Controls, key: string) =>
    [...controls.around]
      .flatMap(([t, control]) => (control === controls.byKey.get(key) ? [charOf(t)] : []))
      .join("");
  const filled: Filled = {
    controls: new Set(),
    before: new Map(),
    after: new Map(),
    styles: new Map(),
  };
  const prompts = new Set<string>();
  for (const [key, control] of mine.byKey) {
    const other = theirs.byKey.get(key);
    if (!other) continue;
    filled.controls.add(control);
    if (textIn(mine, key) === textIn(theirs, key)) continue;
    const style = child(control, "sdtPr");
    if (!style) continue;
    filled.styles.set(control, valued(style, child(other, "sdtPr")));
    if (child(style, "showingPlcHdr")) prompts.add(key);
  }
  /** A character is the same only in the same control; a prompt's are not a value's. */
  const placed = (char: string, key: string | undefined, prompt = false) =>
    key === undefined ? char : `${char} ${key}${prompt ? " prompt" : ""}`;

  /** The last control that both have in each paragraph: its end is not that of one made before. */
  const lasts = (list: Token[], controls: Controls, other: Controls) => {
    const found = new Map<Char, string>();
    let key: string | undefined;
    for (const t of list) {
      if (t.type === "open") {
        const own = controls.keys.get(t.wrapper);
        if (own !== undefined && other.byKey.has(own)) key = own;
      } else if (t.type === "end") {
        if (key !== undefined) found.set(t, key);
        key = undefined;
      }
    }
    return found;
  };
  const [endsMine, endsTheirs] = [lasts(tokens, mine, theirs), lasts(tokensNow, theirs, mine)];

  const whole: { char: string; of?: Char; group?: object }[] = [];
  old.forEach((of, i) => {
    for (const text of drawn.get(i) ?? []) {
      const group = {};
      for (const char of text) whole.push({ char, group });
    }
    const key = sharedBy(mine, theirs, of) ?? endsMine.get(of);
    whole.push({ char: placed(charOf(of), key, of.type === "char" && prompts.has(key ?? "")), of });
  });
  const now = tokensNow.filter(isChar);
  const kept = new Map<Char, Char>();
  const typed = new Map<number, Char[]>();
  const found = new Map<number, number>();
  let [i, k] = [0, 0];
  const gaps = gapsOf(
    whole.map((w) => w.char),
    now.map((t) => placed(charOf(t), sharedBy(theirs, mine, t) ?? endsTheirs.get(t))),
  );
  for (const gap of [
    ...gaps,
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
  // where a control begins and ends, among the original's characters
  const edges = new Map<string, { open: Token; close: Token; to: number }>();
  let met = 0;
  const opening = new Map<Element, Token>();
  for (const t of tokens) {
    if (isChar(t)) met++;
    else if (t.type === "open") opening.set(t.wrapper, t);
    else if (t.type === "close") {
      const key = mine.keys.get(t.wrapper);
      const open = opening.get(t.wrapper);
      if (key !== undefined && open) edges.set(key, { open, close: t, to: met });
    }
  }
  const put = (map: Map<Token, Char[]>, at: Token, chars: Char[]) =>
    map.set(at, [...(map.get(at) ?? []), ...chars]);
  /** What is typed before the place: in a control it stays there, and what precedes it before it. */
  const type = (place: number, chars: Char[]) => {
    let rest: Char[] = [];
    for (const t of chars) {
      const key = sharedBy(theirs, mine, t);
      const edge = key === undefined ? undefined : edges.get(key);
      if (!edge) {
        rest.push(t);
        continue;
      }
      if (rest.length) put(filled.before, edge.open, rest);
      rest = [];
      const first = theirs.around.get(t);
      const begun = now.some((c) => theirs.around.get(c) === first && inside.has(c));
      if (place >= edge.to) put(filled.before, edge.close, [t]);
      else if (!begun) put(filled.after, edge.open, [t]);
      else typed.set(place, [...(typed.get(place) ?? []), t]);
    }
    if (rest.length) typed.set(place, [...(typed.get(place) ?? []), ...rest]);
  };
  /** The characters of the original's met so far, as they are now. */
  const inside = new Set<Char>();
  let before = 0;
  let waiting: Char[] = [];
  now.forEach((t, y) => {
    const w = whole[found.get(y) ?? -1];
    if (w?.of) {
      const place = old.indexOf(w.of, before);
      if (waiting.length) type(place, waiting);
      waiting = [];
      kept.set(w.of, t);
      inside.add(t);
      before = place + 1;
    } else if (!w?.group || !full(w.group)) waiting.push(t);
  });
  if (waiting.length) type(old.length, waiting);
  // a paragraph ended before a break, and not after it: the break is the same one
  const isBreak = (t: Char) => t.type === "char" && kindOf(t.node) === "break";
  const breaks = new Map<number, Char[]>();
  let texts = 0;
  for (const t of old) {
    if (kept.has(t)) texts += t.type === "end" ? 0 : 1;
    else if (isBreak(t) && !unseen.has(t)) breaks.set(texts, [...(breaks.get(texts) ?? []), t]);
  }
  const moved = new Map<Char, Char>();
  texts = 0;
  for (const t of now) {
    if (inside.has(t)) texts += t.type === "end" ? 0 : 1;
    else if (charOf(t) === ONE.br) {
      const own = breaks.get(texts)?.shift();
      if (own) moved.set(t, own);
    }
  }
  return { kept, typed, moved, unseen, present, filled, cut: gaps.some((gap) => gap.cut) };
}

/** A control's properties once it has another value: it shows no prompt, and what they say of the
 * value (a tick, a date) is as the engine has it. */
function valued(style: Element, now: Element | undefined): Element {
  const made = style.cloneNode(true) as Element;
  child(made, "showingPlcHdr")?.remove();
  const box = partOf(made, "checkbox");
  const ticked = now && partOf(now, "checkbox");
  if (box && ticked) box.replaceWith(made.ownerDocument.importNode(ticked, true));
  const date = child(made, "date");
  const day = now && child(now, "date")?.getAttributeNS(W, "fullDate");
  if (day) date?.setAttributeNS(W, "w:fullDate", day);
  else date?.removeAttributeNS(W, "fullDate");
  for (const name of ["dropDownList", "comboBox"])
    child(made, name)?.removeAttributeNS(W, "lastValue");
  return made;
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
  { kept, typed, moved, unseen, present, filled, cut }: Compared,
  known: Controls,
  counted: Count,
): Set<Token> {
  const dropped: Count = cut ? new Map() : counted;
  const gone = new Set<Token>();
  /** `told`: it is not sure that the person deleted it, so it is not counted as that. */
  const drop = (from: number, to: number, told = false) => {
    for (const t of tokens.slice(from, to + 1)) {
      if (isChar(t) || gone.has(t) || (t.type === "mark" && present.has(t.node))) continue;
      gone.add(t);
      if (t.type === "close") continue;
      const e = t.type === "mark" ? t.node : t.wrapper;
      const kind = kindOf(e);
      if (kind && !told) add(dropped, kind);
      if (kind === "control" && !told) {
        const style = child(e, "sdtPr");
        if (style) inventory(style, dropped);
      }
    }
  };
  /** Whether something was typed where the text up to a token was. */
  const all = tokens.filter(isChar);
  const replaced = (to: number) => {
    let place = tokens.slice(0, to).filter(isChar).length;
    while (place < all.length && !kept.has(all[place] as Char)) place++;
    return typed.has(place);
  };
  /** Whether there was text between two tokens, and all of it went. */
  const deleted = (from: number, to: number) => {
    const chars = tokens.slice(from, to).filter(isChar);
    return chars.length > 0 && !chars.some((t) => kept.has(t));
  };
  const mine = controlsOf(tokens);
  const opened = new Map<unknown, number>();
  const fields: { begin: number; result?: number }[] = [];
  tokens.forEach((t, i) => {
    if (t.type === "open") opened.set(t.wrapper, i);
    else if (t.type === "close") {
      const from = opened.get(t.wrapper) as number;
      if (filled.controls.has(t.wrapper) || !deleted(from, i)) return;
      // a control the engine never writes may have been given another value
      const key = mine.keys.get(t.wrapper);
      drop(from, i, key !== undefined && !known.byKey.has(key) && replaced(i));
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
          if (field?.result !== undefined && deleted(field.result, i))
            drop(field.begin, i, replaced(i));
        }
      }
    }
  });
  // what the person took out: a break, a picture
  const chars = tokens.filter(isChar);
  const elsewhere = new Set(moved.values());
  for (const t of chars) {
    if (elsewhere.has(t)) continue;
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
  made: Made[] = [];
  #doc: Document;
  #styles: Map<Element, Element>;
  #paragraph: Element;
  /** The wrappers open around what comes, outermost first: the original's and the copy in use. */
  #open: { of: Element; copy: Element; content: Element }[] = [];
  #link?: { of: Element; copy: Element };
  #run?: { of: Element; copy: Element; text?: Element };

  /** `styles`: the properties of content controls whose value changed. */
  constructor(doc: Document, styles: Map<Element, Element>) {
    this.#doc = doc;
    this.#styles = styles;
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

  /** Writes a character; the copy of `node`, when it is one by itself. */
  char(char: string, node: Element, run: Element, link: Element | undefined): Element | undefined {
    if (this.#link?.of !== link) {
      this.#leave();
      if (link) {
        const copy = this.#doc.importNode(link, false) as Element;
        this.#content().append(copy);
        this.#link = { of: link, copy };
      }
    }
    if (this.#run?.of !== run) this.#start(run, this.#link?.copy ?? this.#content());
    if (!isW(node, "t")) return this.#add(node);
    const current = this.#run as { copy: Element; text?: Element };
    if (!current.text) {
      current.text = this.#doc.createElementNS(W, "w:t");
      current.text.setAttribute("xml:space", "preserve");
      current.copy.append(current.text);
    }
    current.text.append(char);
    return undefined;
  }

  /** Ends the paragraph; a wrapper still open goes on in the next one. */
  end(style: Element | undefined, of?: Element): void {
    this.#leave();
    if (style) this.#paragraph.prepend(this.#doc.importNode(style, true));
    this.#paragraph.normalize();
    this.made.push({ paragraph: this.#paragraph, of });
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
      if (/Pr$/.test(e.localName))
        copy.append(
          this.#doc.importNode((isW(e, "sdtPr") && this.#styles.get(wrapper)) || e, true),
        );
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

  #add(node: Element): Element {
    const run = this.#run as { copy: Element; text?: Element };
    const copy = this.#doc.importNode(node, true);
    run.copy.append(copy);
    run.text = undefined;
    return copy;
  }
}
