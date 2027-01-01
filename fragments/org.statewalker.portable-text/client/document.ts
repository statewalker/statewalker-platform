// A Markdown file as the editor's blocks, and back, without respelling what nobody edited.
//
// The file is cut into its top-level pieces (a heading, a paragraph, a whole list, a table…).
// Each keeps its source beside the blocks it gave, and saving writes that source again for every
// piece whose blocks are as they were; only the others are written from their blocks. What the
// blocks can't hold (the YAML properties at the top, footnotes, a list that starts at 3) is one
// `source` block: its Markdown, edited as text.
import type { PortableTextBlock } from "@portabletext/editor";
import { marked } from "marked";
import { blocksToMarkdown, markdownToBlocks } from "./markdown.js";
import { gaps, pairs } from "./pairs.js";

/** The block that holds Markdown the editor has no blocks for. */
export interface SourceBlock {
  _type: "source";
  _key: string;
  markdown: string;
  /** The file's YAML front matter: always written first. */
  properties?: boolean;
}

interface Piece {
  /** Its text in the file, the blank lines after it included, each line's end as "\n". */
  source: string;
  /** The same, letter for letter. */
  raw: string;
  /** Its blocks' keys; none for a piece that isn't shown (link definitions). */
  keys: string[];
}

export interface MarkdownDocument {
  /** The text it was read from. */
  text: string;
  blocks: PortableTextBlock[];
  pieces: Piece[];
  /** Each block as it was read: its piece, and its content to compare. */
  read: Map<string, { piece: number; content: string }>;
  /** The line end of what is written anew: the one most of the file has. */
  eol: "\n" | "\r\n";
}

const FRONT_MATTER = /^---[ \t]*\n(?:[\s\S]*?\n)?---[ \t]*(?:\n+|$)/;

/** A note's text without its properties, its lines ended by `\n`. */
export const withoutProperties = (text: string) =>
  text.replace(/\r\n/g, "\n").replace(FRONT_MATTER, "");

const FOOTNOTE = /^ {0,3}\[\^[^\]]+\]:/m;

let made = 0;
const newKey = () => `m${(++made).toString(36)}`;

const asSource = (block: PortableTextBlock) =>
  block._type === "source" ? (block as unknown as SourceBlock) : undefined;

/** A block's content whatever its fields' order, without the empty lists the editor adds. */
export function contentOf(value: unknown): string {
  return JSON.stringify(value, (_key, entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return entry;
    return Object.fromEntries(
      Object.entries(entry)
        .filter(([, v]) => v !== undefined && !(Array.isArray(v) && v.length === 0))
        .sort(([a], [b]) => (a < b ? -1 : 1)),
    );
  });
}

/** What `markdown` shows, to tell whether two spellings say the same. */
function shows(markdown: string, exact: boolean): string {
  const html = marked.parse(markdown, { gfm: true, async: false });
  return exact
    ? html.trim()
    : html
        .replace(/\s+/g, " ")
        .replace(/> | </g, (m) => m.trim())
        .trim();
}

/** The top-level pieces of `body`: together they are `body`, letter for letter. */
function cut(body: string): { source: string; type: string }[] {
  const pieces: { source: string; type: string }[] = [];
  let before = "";
  for (const token of marked.lexer(body, { gfm: true })) {
    const last = pieces.at(-1);
    if (token.type !== "space") {
      // `[^1]: https://example.com` is a footnote, not the definition of a link
      const type = token.type === "def" && FOOTNOTE.test(token.raw) ? "footnote" : token.type;
      pieces.push({ source: before + token.raw, type });
      before = "";
    } else if (last) last.source += token.raw;
    else before += token.raw;
  }
  const whole = pieces.map((p) => p.source).join("") + (pieces.length ? "" : before);
  // a text the lexer changes on its way can't be cut: it stays one piece
  if (whole === body) return pieces;
  return body.trim() ? [{ source: body, type: "whole" }] : [];
}

const sourceBlock = (markdown: string, properties?: true): PortableTextBlock => ({
  _type: "source",
  _key: newKey(),
  markdown,
  ...(properties ? { properties } : {}),
});

/** The front matter `markdown` as a block to write, in the place of the one it was read as. */
export const propertiesBlock = (
  markdown: string,
  was: PortableTextBlock = sourceBlock("", true),
): PortableTextBlock => ({ ...was, markdown });

/** Whether a block is the file's front matter. */
export const isProperties = (block: PortableTextBlock) => !!asSource(block)?.properties;

/** The front matter a block holds; "" for no block. */
export const frontMatter = (block: PortableTextBlock | undefined) =>
  (block && asSource(block)?.markdown) ?? "";

/** Math, which the editor has no blocks for: `$$`, or `$…$` with a backslash, which a paragraph
 * loses. */
const hasMath = (markdown: string) =>
  /\$\$|\$[^$]*\\[^$]*\$/.test(markdown.replace(/(`+)[\s\S]*?\1/g, ""));

/** Whether a table in `markdown` has a row of more cells than its header: Markdown shows none of
 * them, so its blocks would lose them. */
function hidesCells(markdown: string): boolean {
  let found = false;
  marked.walkTokens(marked.lexer(markdown, { gfm: true }), (token) => {
    if (token.type !== "table") return;
    const columns = (token as { header: unknown[] }).header.length;
    for (const line of token.raw.trim().split("\n")) {
      const row = line.trim().replace(/^\|/, "");
      // a `|` after an odd number of backslashes is text
      const ends = [...row.matchAll(/(\\*)\|/g)].filter((m) => (m[1]?.length ?? 0) % 2 === 0);
      const closed = ends.at(-1);
      const last = closed && closed.index + closed[0].length === row.length ? 0 : 1;
      if (ends.length + last > columns) found = true;
    }
  });
  return found;
}

/** A table whose header is empty, which reading leaves out, with that row again: a Markdown table
 * always has one, and its first row of cells would be written in its place. */
function withHeader(block: PortableTextBlock): PortableTextBlock {
  const { headerRows, rows = [] } = block as Table;
  const first = rows[0];
  if (block._type !== "table" || headerRows || !first) return block;
  const cells = first.cells?.map((cell) => ({
    ...cell,
    _key: newKey(),
    value: [
      {
        _type: "block",
        _key: newKey(),
        style: "normal",
        markDefs: [],
        children: [{ _type: "span", _key: newKey(), text: "", marks: [] }],
      },
    ],
  }));
  const header = { ...first, _key: newKey(), cells };
  return { ...block, headerRows: 1, rows: [header, ...rows] } as PortableTextBlock;
}

/** A special block of the file: a quote whose first line says of which kind it is. */
export interface CalloutBlock {
  _type: "callout";
  _key: string;
  /** The word in `[!…]`, as the file has it. */
  tone: string;
  content: PortableTextBlock[];
}
const asCallout = (block: PortableTextBlock) =>
  block._type === "callout" ? (block as unknown as CalloutBlock) : undefined;

/** A quote that Markdown's readers draw as a special block. */
const CALLOUT = /^ {0,3}> ?\[!(?:note|tip|important|warning|caution)\][ \t]*(?:\n|$)/i;

/** What a special block may hold: text, lists and code, as the editor's schema has it. */
export const IN_CALLOUT: ReadonlySet<string> = new Set(["block", "code"]);

/** The special block `markdown` is, when it is one the editor can hold. */
function calloutOf(markdown: string, definitions: string): PortableTextBlock | undefined {
  const [first = "", ...lines] = markdown.split("\n");
  const tone = /^ {0,3}> ?\[!([\w-]+)\][ \t]*$/.exec(first)?.[1];
  // a line without its ">" still belongs to the quote, and would be respelled
  if (!tone || !lines.every((line) => /^ {0,3}>/.test(line))) return undefined;
  const body = lines.map((line) => line.replace(/^ {0,3}> ?/, "")).join("\n");
  const content = cut(body).flatMap((piece) => blocksOf(piece, definitions));
  if (!content.every((block) => IN_CALLOUT.has(block._type))) return undefined;
  return { _type: "callout", _key: newKey(), tone, content: content.length ? content : [empty()] };
}

/** An empty paragraph. */
const empty = (): PortableTextBlock => ({
  _type: "block",
  _key: newKey(),
  style: "normal",
  markDefs: [],
  children: [{ _type: "span", _key: newKey(), text: "", marks: [] }],
});

/** A special block as Markdown: its content, each line after a ">". */
const calloutText = ({ tone, content }: CalloutBlock, doc?: MarkdownDocument) =>
  [`[!${tone.replace(/[^\w-]/g, "") || "NOTE"}]`, ...write(content ?? [], doc).split("\n")]
    .map((line) => (line ? `> ${line}` : ">"))
    .join("\n")
    // one with nothing in it yet
    .replace(/^(.*)\n>$/, "$1");

/** The blocks of a piece, or a `source` block when they would not say the same again. */
function blocksOf(
  piece: { source: string; type: string },
  definitions: string,
): PortableTextBlock[] {
  const { source, type } = piece;
  const markdown = source.trim() === "" ? "" : source.replace(/^\n+|\s+$/g, "");
  const asText =
    type === "whole" ||
    FOOTNOTE.test(markdown) ||
    (type !== "code" && (hasMath(markdown) || hidesCells(markdown)));
  if (!asText) {
    // only what stands in brackets can name one
    const named = definitions && type !== "code" && markdown.includes("]");
    const context = named ? `\n\n${definitions}` : "";
    const callout = type === "blockquote" ? calloutOf(markdown, definitions) : undefined;
    if (callout) {
      const again = calloutText(callout as unknown as CalloutBlock);
      if (shows(again + context, false) === shows(markdown + context, false)) return [callout];
    }
    if (type === "blockquote" && CALLOUT.test(markdown)) return [sourceBlock(markdown)];
    const blocks = markdownToBlocks(markdown + context).map(withHeader);
    const exact = type === "code";
    const again = blocksToMarkdown(blocks);
    if (blocks.length && shows(again + context, exact) === shows(markdown + context, exact))
      return blocks.map((block) => ({ ...block, _key: newKey() }));
  }
  return [sourceBlock(markdown)];
}

/** Reads a Markdown file. */
export function readDocument(text: string): MarkdownDocument {
  const windows = text.split("\r\n").length - 1;
  const eol = windows * 2 > text.split("\n").length - 1 ? "\r\n" : "\n";
  const body = text.replace(/\r\n/g, "\n");
  const properties = FRONT_MATTER.exec(body)?.[0] ?? "";
  const doc: MarkdownDocument = { text, blocks: [], pieces: [], read: new Map(), eol };
  let at = 0;
  const add = (source: string, blocks: PortableTextBlock[]) => {
    const from = at;
    for (const _ of source.split("")) at += text.startsWith("\r\n", at) ? 2 : 1;
    const raw = text.slice(from, at);
    for (const block of blocks)
      doc.read.set(block._key, { piece: doc.pieces.length, content: contentOf(block) });
    doc.pieces.push({ source, raw, keys: blocks.map((block) => block._key) });
    doc.blocks.push(...blocks);
  };
  if (properties) add(properties, [sourceBlock(properties.trimEnd(), true)]);
  const pieces = cut(body.slice(properties.length));
  const definitions = pieces
    .filter((piece) => piece.type === "def")
    .map((piece) => piece.source.trim())
    .join("\n");
  for (const piece of pieces)
    add(piece.source, piece.type === "def" ? [] : blocksOf(piece, definitions));
  return doc;
}

/** A piece of the text being saved: where it stood in the file, if it did. */
interface Written {
  source: string;
  /** For a piece as it was: its text letter for letter. */
  raw?: string;
  piece?: number;
}

interface Table {
  headerRows?: number;
  alignment?: (string | null)[];
  rows?: { cells?: { _key?: string; value?: PortableTextBlock[] }[] }[];
}

/** Each column's alignment. The editor's handles move, add and delete cells and leave the table's
 * list of alignments as it was: a column's is the one its cells were read with. */
function alignmentOf(table: Table, read: Table | undefined): Table["alignment"] {
  if (!read?.alignment || !table.rows) return table.alignment;
  const was = new Map<string, string | null>();
  for (const row of read.rows ?? [])
    row.cells?.forEach((cell, i) => {
      if (cell._key) was.set(cell._key, read.alignment?.[i] ?? null);
    });
  const columns = Math.max(0, ...table.rows.map((row) => row.cells?.length ?? 0));
  return Array.from({ length: columns }, (_, i) => {
    const known = table.rows?.find((row) => was.has(row.cells?.[i]?._key ?? ""));
    return was.get(known?.cells?.[i]?._key ?? "") ?? null;
  });
}

/** A table as Markdown can hold it: its first row the header, a line of text in each cell, where
 * what was written on several lines is apart by line breaks. */
function plainTable(block: PortableTextBlock, read: Table | undefined): PortableTextBlock {
  if (block._type !== "table") return block;
  const cell = (value: PortableTextBlock[] = []) => {
    const texts = value.filter((b) => b._type === "block");
    if (texts.length !== value.length || !texts.length) return value;
    const children = texts.flatMap((b, i) => [
      ...(i ? [{ _type: "span", _key: newKey(), text: "\n", marks: [] }] : []),
      ...(b.children as object[]),
    ]);
    const markDefs = texts.flatMap((b) => (b.markDefs as object[] | undefined) ?? []);
    return [{ _type: "block", _key: newKey(), style: "normal", markDefs, children }];
  };
  const rows = (block as Table).rows?.map((row) => ({
    ...row,
    cells: row.cells?.map((c) => ({ ...c, value: cell(c.value) })),
  }));
  const alignment = alignmentOf(block as Table, read);
  return { ...block, headerRows: 1, rows, ...(alignment && { alignment }) } as PortableTextBlock;
}

/** A language that ends no code block: a backtick or a line break in it would. */
export const languageOf = (text: string) => text.replace(/[`\r\n]+/g, "");

/** Blocks as Markdown, the `source` blocks among them as they are. */
function write(blocks: readonly PortableTextBlock[], doc?: MarkdownDocument): string {
  const parts: string[] = [];
  let run: PortableTextBlock[] = [];
  const end = () => {
    const markdown = blocksToMarkdown(run).trimEnd();
    if (markdown.trim()) parts.push(markdown);
    run = [];
  };
  for (const block of blocks) {
    const source = asSource(block);
    const callout = asCallout(block);
    if (callout) {
      end();
      parts.push(calloutText(callout, doc));
    } else if (block._type === "code")
      run.push({
        ...block,
        language: languageOf(String((block as { language?: string }).language ?? "")),
      });
    else if (!source) {
      const read = doc?.read.get(block._key)?.content;
      run.push(plainTable(block, read ? (JSON.parse(read) as Table) : undefined));
    } else {
      end();
      if (source.markdown?.trim()) parts.push(source.markdown);
    }
  }
  end();
  return parts.join("\n\n");
}

/** A text without the line ends it closes with; the spaces after its last word stay. */
const unended = (text: string) => text.replace(/(?:\r?\n[ \t]*)+$/, "");

/** `text`, which `blocks` were written as, with the spaces that ended its lines in the file. The
 * blocks don't hold them, and they may be the space another person typed before their next word. */
function withLineSpaces(
  text: string,
  blocks: readonly PortableTextBlock[],
  doc: MarkdownDocument,
): string {
  const filled = (value: string) => value.split("\n").filter((line) => line.trim());
  const ends = new Map<number, string>();
  const old: string[] = [];
  for (const index of new Set(blocks.map((b) => doc.read.get(b._key)?.piece))) {
    const piece = index === undefined ? undefined : doc.pieces[index];
    if (!piece || !/[ \t]$/m.test(piece.source)) continue;
    const read = filled(
      write(
        doc.blocks.filter((b) => piece.keys.includes(b._key)),
        doc,
      ),
    );
    const source = filled(piece.source);
    if (read.length !== source.length) continue;
    source.forEach((line, i) => {
      const end = /[ \t]+$/.exec(line)?.[0];
      // a line break is written in its own way
      if (end && !/[ \t\\]$/.test(read[i] as string)) ends.set(old.length + i, end);
    });
    old.push(...read);
  }
  if (!ends.size) return text;
  const lines = text.split("\n");
  // an item added or taken away above gives the ones after it another number
  const unnumbered = (line: string) => line.replace(/^([\s>]*)\d+(?=[.)]\s)/, "$1#");
  const same = pairs(old.map(unnumbered), lines.map(unnumbered));
  // a line edited before its last word is the same line too
  const word = (line = "") => /\S+$/.exec(line)?.[0];
  for (const { a, b } of gaps(same, old.length, lines.length))
    if (a.length === b.length)
      a.forEach((i, k) => {
        const j = b[k] as number;
        if (word(old[i]) === word(lines[j])) same.push([i, j]);
      });
  for (const [i, j] of same) lines[j] += ends.get(i) ?? "";
  return lines.join("\n");
}

/** Puts back the pieces that aren't shown, each after the piece it followed. */
function withHidden(doc: MarkdownDocument, written: Written[]): Written[] {
  const out = [...written];
  doc.pieces.forEach((piece, i) => {
    if (piece.keys.length) return;
    let at = out.findLastIndex((w) => w.piece !== undefined && w.piece < i) + 1;
    // a definition whose neighbours are gone goes to the end, never above the properties
    if (at === 0 && i > 0) at = out.length;
    out.splice(at, 0, { source: piece.source, raw: piece.raw, piece: i });
  });
  return out;
}

/** The pieces of `doc` that `blocks` still holds as they were, by the place of their first block. */
function keptIn(doc: MarkdownDocument, blocks: readonly PortableTextBlock[]): Map<number, number> {
  const kept = new Map<number, number>();
  const pieceAt = (i: number) => doc.read.get(blocks[i]?._key as string)?.piece;
  for (let i = 0; i < blocks.length; i++) {
    const index = pieceAt(i);
    const keys = index === undefined ? undefined : doc.pieces[index]?.keys;
    const same = keys?.every((key, k) => {
      const at = blocks[i + k];
      return at?._key === key && contentOf(at) === doc.read.get(key)?.content;
    });
    if (index === undefined || !keys || !same) continue;
    kept.set(i, index);
    i += keys.length - 1;
  }
  // A list is written as a whole: one that an item was added to, at its start or its end, is not
  // as it was. The list that stood beside it in the file is another one, but for an item nested
  // under this one since.
  const inKept = (i: number) =>
    [...kept].some(
      ([from, piece]) => i >= from && i < from + (doc.pieces[piece]?.keys.length ?? 0),
    );
  const joins = (i: number, piece: number) =>
    !!blocks[i]?.listItem &&
    !inKept(i) &&
    (Number(blocks[i]?.level ?? 1) > 1 || Math.abs((pieceAt(i) ?? -2) - piece) !== 1);
  for (let more = true; more; ) {
    more = false;
    for (const [from, piece] of kept) {
      const to = from + (doc.pieces[piece]?.keys.length ?? 0);
      if (!blocks[from]?.listItem || !(joins(from - 1, piece) || joins(to, piece))) continue;
      kept.delete(from);
      more = true;
    }
  }
  return kept;
}

/** The file's text for the blocks `now`: the text it was read from while they are unchanged. */
export function writeDocument(
  doc: MarkdownDocument,
  now: readonly PortableTextBlock[] | undefined,
): string {
  const all = now ?? [];
  const first = all.findIndex((block) => asSource(block)?.properties);
  const blocks =
    first > 0 ? [all[first] as PortableTextBlock, ...all.filter((_, i) => i !== first)] : all;
  const written: Written[] = [];
  let edited: PortableTextBlock[] = [];
  const end = () => {
    const source = withLineSpaces(write(edited, doc), edited, doc);
    // still in the place of the piece its first known block came from
    const piece = edited.map((b) => doc.read.get(b._key)?.piece).find((p) => p !== undefined);
    if (source) written.push({ source, ...(piece !== undefined ? { piece } : {}) });
    edited = [];
  };
  const kept = keptIn(doc, blocks);
  for (let i = 0; i < blocks.length; ) {
    const index = kept.get(i);
    const piece = index === undefined ? undefined : doc.pieces[index];
    if (piece) {
      end();
      written.push({ source: piece.source, raw: piece.raw, piece: index });
      i += piece.keys.length;
    } else {
      edited.push(blocks[i] as PortableTextBlock);
      i++;
    }
  }
  end();
  const parts = withHidden(doc, written);
  const same =
    parts.length === doc.pieces.length &&
    parts.every((p, i) => p.piece === i && p.source === doc.pieces[i]?.source);
  // an empty file is read as no blocks, and the editor shows one empty paragraph
  if (same || (!parts.length && !doc.pieces.length)) return doc.text;
  let text = "";
  parts.forEach((part, i) => {
    const before = parts[i - 1];
    const neighbours =
      before?.piece !== undefined &&
      part.piece === before.piece + 1 &&
      before.source === doc.pieces[before.piece]?.source &&
      part.source === doc.pieces[part.piece]?.source;
    if (i > 0 && !neighbours && !/\n[ \t]*\r?\n$/.test(text))
      text = `${unended(text)}${doc.eol}${doc.eol}`;
    text += part.raw ?? part.source.replace(/\n/g, doc.eol);
  });
  // the file ends as it did when its last piece is the last one still, else with one newline
  if (parts.at(-1)?.source !== doc.pieces.at(-1)?.source) text = unended(text);
  if (text && !text.endsWith("\n")) text += doc.eol;
  return text;
}

/** The block at `line` (1 for the first) of what `blocks` are written as, and the line of its own
 * text: a code block's first line is after its fence. */
export function blockAtLine(
  doc: MarkdownDocument,
  blocks: readonly PortableTextBlock[],
  line: number,
): { block: PortableTextBlock; line: number } | undefined {
  // read again, the text has the same blocks, each with its place
  const { pieces } = readDocument(writeDocument(doc, blocks));
  let end = 0;
  let index = 0;
  for (const { source, keys } of pieces) {
    const start = end;
    end += source.split("\n").length - 1;
    if (keys.length && line <= Math.max(end, start + 1)) {
      const within = line - start;
      const block = blocks[index + Math.min(Math.max(within, 1), keys.length) - 1];
      return block && { block, line: block._type === "code" ? Math.max(within - 1, 1) : within };
    }
    index += keys.length;
  }
  const block = blocks.at(-1);
  return block && { block, line: 1 };
}

/** The document's headings, in its order, each with its block's key. */
export function headingsOf(blocks: readonly PortableTextBlock[]) {
  return blocks.flatMap((b) => {
    const level = /^h([1-6])$/.exec(String(b.style ?? ""))?.[1];
    if (!level || !Array.isArray(b.children)) return [];
    const words = (b.children as { text?: unknown }[]).map((c) =>
      typeof c.text === "string" ? c.text : "",
    );
    return [{ key: b._key, level: Number(level), label: words.join("").trim() || "…" }];
  });
}
