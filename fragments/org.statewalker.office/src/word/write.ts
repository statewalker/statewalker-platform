// Portable Text (what Markdown is read as) written as paragraphs and tables of a Word document, in
// the look the document has: its own heading styles, the font and spacing of its text, the list its
// neighbour is in.

import type { ContentBlock } from "@statewalker/system.files/api";
import type { Lists, PICTURES, Styles, WordFile } from "./package.js";
import { runText } from "./text.js";
import { escaped } from "./tree.js";

/** How the document's text looks: properties as they are written. */
export interface Look {
  /** A paragraph's properties, in Word's order, and a run's. */
  paragraph: string;
  run: string;
}

/** What a heading has that begins a new page. */
export const NEW_PAGE = "newPage";

/** The list a new item goes on. */
export interface ListOn {
  /** The number of the list, and the level of the item beside it, from 0. */
  num: string;
  level: number;
  ordered: boolean;
  look: Look;
}

export interface Writing {
  file: WordFile;
  styles: Styles;
  lists: Lists;
  /** The look of the document's text. */
  text: Look;
  /** The document's own headings, by level. */
  heading(level: number): Look | undefined;
  /** The list the first items go on. */
  list?: ListOn;
  /** The width of the text, in twentieths of a point. */
  width: number;
  /** The style of the document's tables. */
  table?: string;
  /** The bytes of a picture, by the address the text gives it. */
  picture(src: string): Promise<Uint8Array | undefined>;
  /** What could not be written, told to whoever asked. */
  left: string[];
  /** The names of the new document's headings, for links to them. */
  anchors?: Map<string, string> | undefined;
}

/** The order Word wants a paragraph's and a run's properties in. */
const ORDER = {
  p: "pStyle keepNext keepLines pageBreakBefore widowControl numPr pBdr shd tabs suppressAutoHyphens bidi spacing ind contextualSpacing jc textDirection textAlignment outlineLvl",
  r: "rStyle rFonts b bCs i iCs caps smallCaps strike color sz szCs highlight u shd vertAlign rtl cs lang",
};
/** `sets` of properties as one, in Word's order; of two of a name the later one stays. */
function properties(kind: "p" | "r", ...sets: string[]): string {
  const all = new Map<string, string>();
  for (const set of sets)
    for (const [xml, name = ""] of set.matchAll(/<w:(\w+)(?:[^<>]*\/>|[^<>]*>.*?<\/w:\1>)/gs))
      all.set(name, xml);
  const order = ORDER[kind].split(" ");
  const inner = [...all]
    .sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
    .map(([, xml]) => xml)
    .join("");
  return inner && `<w:${kind}Pr>${inner}</w:${kind}Pr>`;
}

export const paragraphXml = (paragraph: string, inner: string) =>
  `<w:p>${paragraph && properties("p", paragraph)}${inner}</w:p>`;
export const runXml = (run: string, text: string) =>
  text && `<w:r>${properties("r", run)}${runText(text)}</w:r>`;

const MARKS: Record<string, string> = {
  strong: "<w:b/><w:bCs/>",
  em: "<w:i/><w:iCs/>",
  "strike-through": "<w:strike/>",
  underline: '<w:u w:val="single"/>',
  code: '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>',
};

interface Span {
  _type: string;
  text?: string;
  marks?: string[];
  src?: string;
  alt?: string;
}
const listOf = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);

/** The name of a heading in links to it, as GitHub makes them. */
export const anchorOf = (title: string) =>
  title
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
export const titleOf = (block: ContentBlock) =>
  listOf<Span>(block.children)
    .map((s) => s.text ?? "")
    .join("");
/** Word takes names of letters, digits and `_`, at most 40, that begin with a letter. */
const bookmarkOf = (n: number) => `heading_${n}`;

/** The names of the headings of `blocks`, by the address a link to one has. */
export function anchorsOf(blocks: readonly ContentBlock[]): Map<string, string> {
  const anchors = new Map<string, string>();
  let n = 0;
  for (const block of blocks) {
    if (!/^h[1-6]$/.test(String(block.style))) continue;
    const name = anchorOf(titleOf(block));
    let own = name;
    for (let i = 1; anchors.has(own); i++) own = `${name}-${i}`;
    anchors.set(own, bookmarkOf(++n));
  }
  return anchors;
}

/** The size of a picture in points of the screen, by its bytes; undefined for one Word does not
 * show. */
export function pictureOf(
  bytes: Uint8Array,
): { kind: keyof typeof PICTURES; width: number; height: number } | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const size = (kind: keyof typeof PICTURES, width: number, height: number) =>
    width && height ? { kind, width, height } : undefined;
  if (bytes.length < 24) return undefined;
  if (view.getUint32(0) === 0x89504e47) return size("png", view.getUint32(16), view.getUint32(20));
  if (view.getUint32(0) === 0x47494638)
    return size("gif", view.getUint16(6, true), view.getUint16(8, true));
  if (view.getUint16(0) !== 0xffd8) return undefined;
  for (let at = 2; at + 9 < bytes.length; ) {
    if (bytes[at] !== 0xff) return undefined;
    const mark = bytes[at + 1] as number;
    // a frame's header holds the size
    if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark))
      return size("jpeg", view.getUint16(at + 7), view.getUint16(at + 5));
    at += mark === 0xff ? 1 : 2 + view.getUint16(at + 2);
  }
  return undefined;
}

/** A point of the screen, and a twentieth of a point, in the units of drawings. */
const [PIXEL, TWIP] = [9525, 635];
const DRAWING = "http://schemas.openxmlformats.org/drawingml/2006";

/** Writes `blocks`: the XML of the paragraphs and tables they make. */
export async function written(blocks: readonly ContentBlock[], to: Writing): Promise<string[]> {
  const { file, styles, lists, left, width } = to;
  const made: string[] = [];
  const pictures = new Map<string, string>();
  let headings = 0;
  let drawings = Math.max(
    0,
    ...[...file.text("word/document.xml").matchAll(/<wp:docPr\s[^<>]*?\bid="(\d{1,9})"/g)].map(
      ([, id]) => Number(id),
    ),
  );
  let marked = Math.max(
    0,
    ...[
      ...file.text("word/document.xml").matchAll(/<w:bookmarkStart\s[^<>]*?w:id="(\d{1,9})"/g),
    ].map(([, id]) => Number(id)),
  );

  async function picture({ src = "", alt = "" }: Span): Promise<string> {
    const bytes = await to.picture(src);
    const size = bytes && pictureOf(bytes);
    if (!size) {
      // an address written in place is no name
      const name = src.startsWith("data:") ? "in the text" : src;
      left.push(`the picture ${name} (${bytes ? "not a PNG, JPEG or GIF" : "not found"})`);
      return runXml(to.text.run, alt && `[${alt}]`);
    }
    const id = pictures.get(src) ?? file.picture(bytes, size.kind);
    pictures.set(src, id);
    const scale = Math.min(1, (width * TWIP) / (size.width * PIXEL));
    const [cx, cy] = [size.width, size.height].map((n) =>
      Math.max(1, Math.round(n * PIXEL * scale)),
    );
    const n = ++drawings;
    const text = escaped(alt);
    return `<w:r><w:drawing><wp:inline xmlns:wp="${DRAWING}/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="Picture ${n}" descr="${text}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="${DRAWING}/main" noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic xmlns:a="${DRAWING}/main"><a:graphicData uri="${DRAWING}/picture"><pic:pic xmlns:pic="${DRAWING}/picture"><pic:nvPicPr><pic:cNvPr id="${n}" name="Picture ${n}" descr="${text}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  }

  async function runs(block: ContentBlock, look: string): Promise<string> {
    const links = new Map(
      listOf<{ _key: string; href?: string }>(block.markDefs).map((d) => [d._key, d.href ?? ""]),
    );
    let xml = "";
    for (const span of listOf<Span>(block.children)) {
      if (span._type === "image") {
        xml += await picture(span);
        continue;
      }
      const marks = span.marks ?? [];
      const href = marks.map((m) => links.get(m)).find((h) => h !== undefined);
      const own = marks.map((m) => MARKS[m] ?? "").join("");
      const anchor = href?.startsWith("#") ? to.anchors?.get(decoded(href.slice(1))) : undefined;
      const linked = anchor !== undefined || /^(https?:|mailto:)/i.test(href ?? "");
      const run = runXml(
        look + (linked ? `<w:rStyle w:val="${escaped(styles.id("Hyperlink"))}"/>` : "") + own,
        span.text ?? "",
      );
      if (!linked) xml += run;
      else if (anchor !== undefined)
        xml += `<w:hyperlink w:anchor="${anchor}">${run}</w:hyperlink>`;
      else
        xml += `<w:hyperlink xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="${linkId(href as string)}">${run}</w:hyperlink>`;
    }
    return xml;
  }
  const targets = new Map<string, string>();
  const linkId = (href: string) => {
    const id = targets.get(href) ?? file.relate("hyperlink", href, true);
    targets.set(href, id);
    return id;
  };

  const style = (name: Parameters<Styles["id"]>[0]) =>
    `<w:pStyle w:val="${escaped(styles.id(name))}"/>`;

  async function table(block: ContentBlock): Promise<string> {
    const rows = listOf<{ cells?: { value?: ContentBlock[] }[] }>(block.rows).map((r) =>
      listOf<{ value?: ContentBlock[] }>(r.cells),
    );
    const columns = Math.max(1, ...rows.map((r) => r.length));
    const each = Math.floor(width / columns);
    const heads = Number(block.headerRows) || 0;
    const sides = listOf<string | null>(block.alignment);
    let xml = `<w:tbl><w:tblPr><w:tblStyle w:val="${escaped(to.table ?? styles.id("Table Grid"))}"/><w:tblW w:w="5000" w:type="pct"/><w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${each}"/>`.repeat(columns)}</w:tblGrid>`;
    for (const [i, row] of rows.entries()) {
      const head = i < heads;
      xml += `<w:tr>${head ? "<w:trPr><w:tblHeader/></w:trPr>" : ""}`;
      for (let c = 0; c < columns; c++) {
        const jc = { center: "center", right: "right" }[sides[c] ?? ""];
        const look = `<w:spacing w:after="0"/>${jc ? `<w:jc w:val="${jc}"/>` : ""}`;
        const inner: string[] = [];
        for (const p of listOf<ContentBlock>(row[c]?.value))
          inner.push(
            paragraphXml(look, await runs(p, to.text.run + (head ? "<w:b/><w:bCs/>" : ""))),
          );
        xml += `<w:tc><w:tcPr><w:tcW w:w="${each}" w:type="dxa"/></w:tcPr>${inner.join("") || paragraphXml(look, "")}</w:tc>`;
      }
      xml += "</w:tr>";
    }
    return `${xml}</w:tbl>`;
  }

  /** The list a run of items is in, and what it says of each level: numbered or not. */
  let now: { num: string; kinds: boolean[]; from: number; look?: Look } | undefined;
  const isItem = (b: ContentBlock | undefined) => typeof b?.listItem === "string";
  const kindAt = (b: ContentBlock) => ({
    level: Math.min(Math.max(Number(b.level) || 1, 1), 9) - 1,
    ordered: b.listItem === "number",
  });
  function listFor(i: number): NonNullable<typeof now> {
    const first = blocks[i] as ContentBlock;
    const { level, ordered } = kindAt(first);
    if (now && (now.kinds[level] ?? ordered) === ordered) {
      now.kinds[level] = ordered;
      return now;
    }
    if (!now && !i && to.list?.ordered === ordered) {
      const { num, level: from, look } = to.list;
      now = { num, kinds: [], from, look };
      // its deeper levels are as that list has them
      now.kinds[level] = ordered;
      return now;
    }
    // the kinds of the levels, up to an item that is otherwise than one of its level before it
    const kinds: boolean[] = [];
    for (let k = i; isItem(blocks[k]); k++) {
      const at = kindAt(blocks[k] as ContentBlock);
      if ((kinds[at.level] ?? at.ordered) !== at.ordered) break;
      kinds[at.level] = at.ordered;
    }
    for (let k = 0; k < kinds.length; k++) kinds[k] ??= kinds[k - 1] ?? ordered;
    now = {
      num: String(lists.add(kinds, ordered ? Number(first.start) || 1 : 1, level)),
      kinds,
      from: 0,
    };
    return now;
  }

  for (const [i, block] of blocks.entries()) {
    if (!isItem(block)) now = undefined;
    if (block._type === "table") made.push(await table(block));
    else if (block._type === "image")
      made.push(paragraphXml(to.text.paragraph, await picture(block as unknown as Span)));
    else if (block._type === "code")
      for (const line of String(block.code ?? "").split("\n"))
        made.push(paragraphXml(style("HTML Preformatted"), runXml("", line)));
    else if (block._type === "horizontal-rule")
      made.push(
        paragraphXml(
          '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr>',
          "",
        ),
      );
    else if (block._type === "callout")
      made.push(
        ...(await written(listOf<ContentBlock>(block.content ?? block.value), {
          ...to,
          anchors: undefined,
        })),
      );
    else if (block._type !== "block") left.push(`a piece of ${block._type}`);
    else if (isItem(block)) {
      const { level } = kindAt(block);
      const list = listFor(i);
      const numPr = `<w:numPr><w:ilvl w:val="${Math.min(level + list.from, 8)}"/><w:numId w:val="${list.num}"/></w:numPr>`;
      const box = block.listItem === "task" ? (block.checked ? "\u2612 " : "\u2610 ") : "";
      const look = list.look ?? { paragraph: style("List Paragraph"), run: to.text.run };
      made.push(
        paragraphXml(look.paragraph + numPr, runXml(look.run, box) + (await runs(block, look.run))),
      );
    } else {
      const level = Number(/^h([1-6])$/.exec(String(block.style))?.[1] ?? 0);
      if (level) {
        const look = to.heading(level) ?? {
          paragraph: style(`heading ${level}` as "heading 1"),
          run: "",
        };
        const inner = await runs(block, look.run);
        const name = to.anchors && [...to.anchors.values()][headings++];
        const id = name && ++marked;
        made.push(
          paragraphXml(
            look.paragraph + (block[NEW_PAGE] ? "<w:pageBreakBefore/>" : ""),
            name
              ? `<w:bookmarkStart w:id="${id}" w:name="${name}"/>${inner}<w:bookmarkEnd w:id="${id}"/>`
              : inner,
          ),
        );
      } else if (block.style === "blockquote")
        made.push(paragraphXml(style("Quote"), await runs(block, "")));
      else made.push(paragraphXml(to.text.paragraph, await runs(block, to.text.run)));
    }
  }
  return made;
}

function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
