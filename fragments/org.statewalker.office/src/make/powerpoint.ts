// A PowerPoint presentation made from Markdown: the first title is the title page; each heading of
// the first two levels, and each line (`---`), begins a slide. What does not fit on a slide goes on
// on the next one, under the same title. How much fits is reckoned from the letters: nothing here
// measures a font.

import type { ContentBlock, Pictures } from "@statewalker/system.files/api";
import { escaped } from "../word/tree.js";
import { pictureOf } from "../word/write.js";
import { NewFile } from "./package.js";
import {
  blocksOf,
  headingOf,
  insideOf,
  Left,
  linksOf,
  type Span,
  spansOf,
  tableOf,
  widthOf,
  wordsOf,
} from "./text.js";
import {
  type Box,
  CONTENT,
  GROUP,
  LAYOUTS,
  master,
  NS,
  PAGE,
  POINT,
  placed,
  THEME,
  TITLE,
  UNDER,
} from "./theme.js";

/** The letters' heights, in points, of a text, a heading in it, code and a table. */
const SIZE = { text: 18, head: 20, code: 14, table: 14 };
/** A line and the space over a paragraph, in points; how wide a letter is beside its height. */
const [LINE, GAP, LETTER] = [1.2, 6, 0.5];
/** The space between two things on a slide, and inside a table's cell, in points. */
const [BETWEEN, SIDE, EDGE] = [14, 7, 4];
/** The least room a picture is drawn in. */
const SMALL = 160;
/** The least width of a table's column, and so how many of them a slide holds. */
const COLUMN = 30;
const COLUMNS = Math.floor(CONTENT.width / COLUMN);
/** The longest text under a title page's title. */
const SUBTITLE = 300;

/** Some words of one look. */
interface Run {
  text: string;
  marks: string[];
  href?: string;
}
/** A paragraph of a slide. */
interface Line {
  runs: Run[];
  /** How it begins: a bullet, a number, or nothing; and how deep it stands. */
  bullet?: string;
  /** Points from the left. */
  indent: number;
  size: number;
  bold?: boolean;
  quiet?: boolean;
}
type Piece =
  | { kind: "text"; lines: Line[]; height: number }
  | {
      kind: "table";
      rows: string[][];
      heights: number[];
      widths: number[];
      heads: number;
      sides: Sides;
      height: number;
    }
  | { kind: "picture"; bytes: Uint8Array; of: Size; alt: string; height: number; width: number };
type Sides = readonly (string | null)[];
type Size = NonNullable<ReturnType<typeof pictureOf>>;
interface Slide {
  title: string;
  pieces: Piece[];
}

const linesIn = (text: string, width: number, size: number) =>
  text
    .split("\n")
    .reduce((n, line) => n + Math.max(1, Math.ceil((widthOf(line) * size * LETTER) / width)), 0);
const wordsIn = (line: Line) => line.runs.map((r) => r.text).join("");
const heightOf = (line: Line) =>
  linesIn(wordsIn(line), CONTENT.width - line.indent, line.size) * line.size * LINE + GAP;

/** A paragraph longer than `room` in two, between words, each run with its look; undefined where
 * nothing of it fits. */
function split(line: Line, room: number): [Line, Line] | undefined {
  const fits = Math.floor((room - GAP) / (line.size * LINE));
  if (fits < 2) return undefined;
  const words = wordsIn(line);
  const perLine = (CONTENT.width - line.indent) / (line.size * LETTER);
  let at = 0;
  for (let width = 0, lines = 1; at < words.length; at++) {
    if (words[at] === "\n") {
      lines += 1;
      width = 0;
    } else width += widthOf(words[at] as string);
    if (width > perLine) {
      lines += 1;
      width = 0;
    }
    if (lines > fits) break;
  }
  const space = Math.max(words.lastIndexOf(" ", at), words.lastIndexOf("\n", at));
  // a text without spaces is cut between two letters, not inside one
  if (space > at / 2) at = space + 1;
  else if (/[\udc00-\udfff]/.test(words[at] ?? "")) at -= 1;
  if (at <= 0 || at >= words.length) return undefined;
  const first: Run[] = [];
  const rest: Run[] = [];
  let from = 0;
  for (const run of line.runs) {
    const here = Math.max(0, Math.min(run.text.length, at - from));
    if (here) first.push({ ...run, text: run.text.slice(0, here) });
    if (here < run.text.length) rest.push({ ...run, text: run.text.slice(here) });
    from += run.text.length;
  }
  const { bullet: _, ...plain } = line;
  return [
    { ...line, runs: first },
    { ...plain, runs: rest },
  ];
}

/** The slides being filled: what does not fit goes on on the next one. */
class Deck {
  readonly slides: Slide[] = [];
  #room = 0;

  begin(title: string): void {
    this.slides.push({ title, pieces: [] });
    this.#room = CONTENT.height;
  }
  get #now(): Slide {
    if (!this.slides.length) this.begin("");
    return this.slides.at(-1) as Slide;
  }
  /** The next slide, under the same title; none after one that is empty. */
  #next(): void {
    if (this.#now.pieces.length) this.begin(this.#now.title);
  }

  text(line: Line, withNext = 0): void {
    let last = this.#now.pieces.at(-1);
    const gap = last && last.kind !== "text" ? BETWEEN : 0;
    // a heading is not left alone at the end of a slide
    if (this.#room - gap < heightOf(line) + withNext) {
      const parts = withNext ? undefined : split(line, this.#room - gap);
      if (parts && heightOf(line) > CONTENT.height / 3) {
        this.#put(parts[0], gap);
        this.#next();
        this.text(parts[1]);
        return;
      }
      if (this.#now.pieces.length) {
        this.#next();
        this.text(line);
        return;
      }
      last = undefined;
    }
    this.#put(line, gap);
  }
  #put(line: Line, gap: number): void {
    const height = heightOf(line);
    const last = this.#now.pieces.at(-1);
    if (last?.kind === "text") {
      last.lines.push(line);
      last.height += height;
    } else this.#now.pieces.push({ kind: "text", lines: [line], height });
    this.#room -= height + gap;
  }

  table(rows: string[][], heads: number, sides: Sides): void {
    const widths = widthsOf(rows);
    const heights = rows.map(
      (row) =>
        Math.max(
          ...row.map((text, i) => linesIn(text, (widths[i] as number) - 2 * SIDE, SIZE.table)),
        ) *
          SIZE.table *
          LINE +
        2 * EDGE,
    );
    const top = heights.slice(0, heads).reduce((a, b) => a + b, 0);
    let at = heads;
    do {
      const gap = this.#now.pieces.length ? BETWEEN : 0;
      let height = top;
      const from = at;
      while (at < rows.length && height + (heights[at] as number) <= this.#room - gap)
        height += heights[at++] as number;
      if (at === from && at < rows.length) {
        // nothing fits here; on a slide of its own, a row stands however high it is
        if (this.#now.pieces.length) {
          this.#next();
          continue;
        }
        height += heights[at++] as number;
      }
      const shown = [...rows.slice(0, heads), ...rows.slice(from, at)];
      const own = [...heights.slice(0, heads), ...heights.slice(from, at)];
      this.#now.pieces.push({
        kind: "table",
        rows: shown,
        heights: own,
        widths,
        heads,
        sides,
        height,
      });
      this.#room -= height + gap;
      if (at < rows.length) this.#next();
    } while (at < rows.length);
  }

  picture(bytes: Uint8Array, of: Size, alt: string): void {
    // a point of the screen is three quarters of a point of paper
    const [width, height] = [of.width * 0.75, of.height * 0.75];
    const fit = (room: number) => Math.min(1, CONTENT.width / width, room / height);
    const gap = () => (this.#now.pieces.length ? BETWEEN : 0);
    if (height * fit(CONTENT.height) > this.#room - gap() && this.#room - gap() < SMALL)
      this.#next();
    const scale = fit(this.#room - gap());
    const own = { width: width * scale, height: height * scale };
    this.#room -= own.height + gap();
    this.#now.pieces.push({ kind: "picture", bytes, of, alt, ...own });
  }
}

/** The widths of a table's columns: by what they hold, none too narrow to read. */
function widthsOf(rows: readonly string[][]): number[] {
  const longest = (rows[0] ?? []).map((_, i) =>
    Math.min(60, Math.max(6, ...rows.map((row) => widthOf(row[i] ?? "")))),
  );
  const sum = longest.reduce((a, b) => a + b, 0);
  const shared = CONTENT.width - COLUMN * longest.length;
  return longest.map((n) => COLUMN + (n / sum) * shared);
}

/** A heading's words, without its pictures. */
const titleOf = (block: ContentBlock) =>
  runsOf(block)
    .runs.map((r) => r.text)
    .join("")
    .trim();

/** A paragraph's words as runs, and the pictures in it. */
function runsOf(block: ContentBlock): { runs: Run[]; pictures: Span[] } {
  const links = linksOf(block);
  const runs: Run[] = [];
  const pictures: Span[] = [];
  for (const span of spansOf(block)) {
    if (span._type === "image") pictures.push(span);
    else if (span.text) {
      const marks = span.marks ?? [];
      const href = marks.map((m) => links.get(m)).find(Boolean);
      runs.push({ text: span.text, marks, ...(href && { href }) });
    }
  }
  return { runs, pictures };
}

export async function makePowerPoint(
  markdown: string,
  picture: Pictures,
): Promise<{ bytes: Uint8Array; left: string[] }> {
  const blocks = blocksOf(markdown);
  const left = new Left();
  const deck = new Deck();
  let cover: { title: string; under: string } | undefined;

  const first = blocks[0];
  if (first && headingOf(first) === 1) {
    blocks.shift();
    // the paragraphs before the next heading stand under the title, when they are few
    for (const { src = "" } of runsOf(first).pictures) left.picture(src, "in the title");
    if (linksOf(first).size) left.add("the links in titles");
    const next = blocks.findIndex((b) => headingOf(b) || b._type === "horizontal-rule");
    const under = next < 0 ? [] : blocks.slice(0, next);
    const words = under.map(wordsOf).join("\n");
    const plain = under.every(
      (b) => b._type === "block" && !b.listItem && !runsOf(b).pictures.length && !linksOf(b).size,
    );
    const fits = plain && words.length <= SUBTITLE;
    cover = { title: titleOf(first), under: fits ? words : "" };
    if (fits) blocks.splice(0, under.length);
    else deck.begin(cover.title);
  }
  // a text whose headings are all lower ones begins a slide with its highest
  const top = Math.max(2, Math.min(...blocks.map(headingOf).filter(Boolean), 6));

  const show = async ({ src = "", alt = "" }: Span) => {
    const bytes = await picture(src);
    const of = bytes && pictureOf(bytes);
    if (bytes && of) return deck.picture(bytes, of, alt);
    left.picture(src, bytes ? "not a PNG, JPEG or GIF" : "not found");
    if (alt) deck.text({ runs: [{ text: `[${alt}]`, marks: [] }], indent: 0, size: SIZE.text });
  };

  async function put(all: readonly ContentBlock[], indent = 0): Promise<void> {
    /** The numbers of the lists that are open, by how deep they are. */
    let numbers: number[] = [];
    for (const block of all) {
      if (!block.listItem) numbers = [];
      const level = headingOf(block);
      if (level && level <= top && !indent) {
        deck.begin(titleOf(block));
        if (linksOf(block).size) left.add("the links in titles");
        for (const one of runsOf(block).pictures) await show(one);
      } else if (block._type === "horizontal-rule") {
        if (!indent) deck.begin("");
      } else if (block._type === "table") {
        const { rows, heads, sides } = tableOf(block);
        for (const p of rows.flat().flatMap(({ value }) => value)) {
          if (linksOf(p).size) left.add("the links in tables");
          for (const { src = "" } of runsOf(p).pictures) left.picture(src, "in a table");
        }
        if (rows[0] && rows[0].length > COLUMNS)
          left.add(`the columns of a table past the first ${COLUMNS}`);
        const texts = rows.map((row) =>
          row.slice(0, COLUMNS).map(({ value }) => value.map(wordsOf).join("\n")),
        );
        if (texts.length) deck.table(texts, Math.min(heads, texts.length), sides);
      } else if (block._type === "image") await show(block as unknown as Span);
      else if (block._type === "code")
        for (const text of String(block.code ?? "").split("\n"))
          deck.text({ runs: [{ text, marks: ["code"] }], indent, size: SIZE.code });
      else if (block._type === "callout") await put(insideOf(block), indent + 24);
      else if (block._type !== "block") left.add(`a piece of ${block._type}`);
      else {
        const { runs, pictures } = runsOf(block);
        const deep = Math.min(Math.max(Number(block.level) || 1, 1), 9);
        const line: Line = { runs, indent, size: SIZE.text };
        if (block.listItem) {
          line.indent += deep * 22;
          numbers.length = Math.min(numbers.length, deep);
          if (block.listItem === "number") {
            const n = (numbers[deep - 1] ?? (Number(block.start) || 1) - 1) + 1;
            numbers[deep - 1] = n;
            line.bullet = `${n}.`;
          } else if (block.listItem === "task") line.bullet = block.checked ? "\u2612" : "\u2610";
          else line.bullet = "\u2022";
        } else if (level) Object.assign(line, { size: SIZE.head, bold: true });
        else if (block.style === "blockquote")
          Object.assign(line, { indent: indent + 24, quiet: true });
        if (runs.length) deck.text(line, level ? 2 * SIZE.text * LINE + GAP : 0);
        for (const one of pictures) await show(one);
      }
    }
  }
  await put(blocks);
  return { bytes: written(cover, deck.slides), left: left.all };
}

// ---- the file --------------------------------------------------------------------------------

function written(
  cover: { title: string; under: string } | undefined,
  slides: readonly Slide[],
): Uint8Array {
  const main = "ppt/presentation.xml";
  const file = new NewFile(main);
  const type = "presentationml";
  const sheet = "ppt/slideMasters/slideMaster1.xml";
  const layouts = LAYOUTS.map((xml, i) => {
    const part = `ppt/slideLayouts/slideLayout${i + 1}.xml`;
    file.add(part, `${type}.slideLayout`, xml);
    file.relate(part, "slideMaster", sheet);
    return part;
  });
  file.add(
    sheet,
    `${type}.slideMaster`,
    master(layouts.map((part) => file.relate(sheet, "slideLayout", part))),
  );
  file.add("ppt/theme/theme1.xml", "theme", THEME);
  file.relate(sheet, "theme", "ppt/theme/theme1.xml");

  const all: ((part: string) => string)[] = [
    ...(cover ? [() => coverXml(cover)] : []),
    // a slide with nothing on it says nothing, but its title does
    ...slides
      .filter(({ title, pieces }) => title || pieces.length)
      .map((slide) => (part: string) => slideXml(slide, part, file)),
  ];
  if (!all.length) all.push((part) => slideXml({ title: "", pieces: [] }, part, file));
  const masterId = file.relate(main, "slideMaster", sheet);
  const listed = all.map((xml, i) => {
    const part = `ppt/slides/slide${i + 1}.xml`;
    file.relate(part, "slideLayout", layouts[cover && !i ? 0 : 1] as string);
    file.add(part, `${type}.slide`, xml(part));
    return `<p:sldId id="${256 + i}" r:id="${file.relate(main, "slide", part)}"/>`;
  });
  file.relate(main, "theme", "ppt/theme/theme1.xml");
  file.add(
    main,
    `${type}.presentation.main`,
    `<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="${masterId}"/></p:sldMasterIdLst><p:sldIdLst>${listed.join("")}</p:sldIdLst><p:sldSz cx="${PAGE.width * POINT}" cy="${PAGE.height * POINT}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
  );
  return file.bytes();
}

const page = (shapes: string) =>
  `<p:sld ${NS}><p:cSld><p:spTree>${GROUP}${shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;

/** A text on a slide, in a place its layout has (`kind`) or in a box of its own. */
const shape = (id: number, name: string, kind: string, box: Box | undefined, paragraphs: string) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr${kind ? '><a:spLocks noGrp="1"/></p:cNvSpPr>' : ' txBox="1"/>'}<p:nvPr>${kind && `<p:ph ${kind}/>`}</p:nvPr></p:nvSpPr><p:spPr>${box ? placed(box) : ""}${kind ? "" : '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/>'}</p:spPr><p:txBody><a:bodyPr${kind ? "" : ' wrap="square" lIns="0" tIns="0" rIns="0" bIns="0"'}><a:normAutofit/></a:bodyPr><a:lstStyle/>${paragraphs || "<a:p/>"}</p:txBody></p:sp>`;

/** Words as runs; a line's end inside them is one there. */
const runXml = (text: string, properties = "", inner = "") =>
  text
    .split("\n")
    .map((part) =>
      part
        ? `<a:r><a:rPr lang="en-US"${properties}${inner ? `>${inner}</a:rPr>` : "/>"}<a:t>${escaped(part)}</a:t></a:r>`
        : "",
    )
    .join("<a:br/>");
const plainXml = (text: string) =>
  text
    .split("\n")
    .map((part) => `<a:p>${runXml(part)}</a:p>`)
    .join("");

const coverXml = ({ title, under }: { title: string; under: string }) =>
  page(
    shape(2, "Title", 'type="ctrTitle"', undefined, plainXml(title)) +
      (under && shape(3, "Subtitle", 'type="subTitle" idx="1"', UNDER, plainXml(under))),
  );

function slideXml({ title, pieces }: Slide, part: string, file: NewFile): string {
  let id = 2;
  let shapes = title ? shape(id++, "Title", 'type="title"', undefined, plainXml(title)) : "";
  // without a title, its content begins where the title would be
  let y = title ? CONTENT.y : TITLE.y;
  let held = false;
  for (const piece of pieces) {
    const n = id++;
    const box = { x: CONTENT.x, y, width: CONTENT.width, height: piece.height };
    y += piece.height + BETWEEN;
    if (piece.kind === "text") {
      const text = piece.lines.map((line) => lineXml(line, part, file)).join("");
      shapes += shape(n, held ? `Text ${n}` : "Content", held ? "" : 'idx="1"', box, text);
      held = true;
    } else if (piece.kind === "table") shapes += tableXml(n, piece, box);
    else {
      const at = file.relate(part, "image", file.picture("ppt", piece.bytes, piece.of.kind));
      shapes += `<p:pic><p:nvPicPr><p:cNvPr id="${n}" name="Picture ${n}" descr="${escaped(piece.alt)}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${at}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${placed({ ...box, width: piece.width })}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
    }
  }
  return page(shapes);
}

function lineXml(line: Line, part: string, file: NewFile): string {
  const hang = line.bullet ? 20 : 0;
  const bullet = !line.bullet
    ? "<a:buNone/>"
    : /^\d+\.$/.test(line.bullet)
      ? `<a:buFont typeface="+mj-lt"/><a:buAutoNum type="arabicPeriod" startAt="${Math.min(32_767, Math.max(1, Number.parseInt(line.bullet, 10)))}"/>`
      : `<a:buFont typeface="Arial"/><a:buChar char="${line.bullet}"/>`;
  const runs = line.runs.map(({ text, marks, href }) => {
    const has = (mark: string) => marks.includes(mark);
    const properties = [
      line.size === SIZE.text ? "" : ` sz="${line.size * 100}"`,
      line.bold || has("strong") ? ' b="1"' : "",
      line.quiet || has("em") ? ' i="1"' : "",
      has("underline") ? ' u="sng"' : "",
      has("strike-through") ? ' strike="sngStrike"' : "",
    ].join("");
    const inner =
      (has("code") ? '<a:latin typeface="Consolas"/><a:cs typeface="Consolas"/>' : "") +
      (href ? `<a:hlinkClick r:id="${file.relate(part, "hyperlink", href, true)}"/>` : "");
    return runXml(text, properties, inner);
  });
  return `<a:p><a:pPr marL="${line.indent * POINT}" indent="${-hang * POINT}">${bullet}</a:pPr>${runs.join("")}</a:p>`;
}

function tableXml(id: number, piece: Extract<Piece, { kind: "table" }>, box: Box): string {
  const { rows, heights, widths, heads, sides } = piece;
  const units = (n: number) => Math.round(n * POINT);
  const edge = ["L", "R", "T"].map((side) => `<a:ln${side} w="0"><a:noFill/></a:ln${side}>`);
  const under = '<a:lnB w="6350"><a:solidFill><a:schemeClr val="accent6"/></a:solidFill></a:lnB>';
  const lines = rows.map((row, r) => {
    const head = r < heads;
    const fill = head ? '<a:solidFill><a:schemeClr val="bg2"/></a:solidFill>' : "<a:noFill/>";
    const cells = row.map((text, c) => {
      const side = { center: "ctr", right: "r" }[sides[c] ?? ""];
      const paragraphs = text
        .split("\n")
        .map(
          (part) =>
            `<a:p><a:pPr${side ? ` algn="${side}"` : ""}><a:spcBef><a:spcPts val="0"/></a:spcBef></a:pPr>${runXml(part, ` sz="${SIZE.table * 100}"${head ? ' b="1"' : ""}`)}</a:p>`,
        );
      return `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${paragraphs.join("")}</a:txBody><a:tcPr marL="${units(SIDE)}" marR="${units(SIDE)}" marT="${units(EDGE)}" marB="${units(EDGE)}">${edge.join("")}${under}${fill}</a:tcPr></a:tc>`;
    });
    return `<a:tr h="${units(heights[r] as number)}">${cells.join("")}</a:tr>`;
  });
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Table ${id}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>${placed(box, "p:xfrm")}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr${heads ? ' firstRow="1"' : ""}/><a:tblGrid>${widths.map((w) => `<a:gridCol w="${units(w)}"/>`).join("")}</a:tblGrid>${lines.join("")}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
}
