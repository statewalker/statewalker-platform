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

/** The block that holds Markdown the editor has no blocks for. */
export interface SourceBlock {
  _type: "source";
  _key: string;
  markdown: string;
  /** The file's YAML front matter: always written first. */
  properties?: boolean;
}

interface Piece {
  /** Its text in the file, the blank lines after it included. */
  source: string;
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
  eol: "\n" | "\r\n";
}

const FRONT_MATTER = /^---[ \t]*\n(?:[\s\S]*?\n)?---[ \t]*(?:\n+|$)/;

let made = 0;
const newKey = () => `m${(++made).toString(36)}`;

const asSource = (block: PortableTextBlock) =>
  block._type === "source" ? (block as unknown as SourceBlock) : undefined;

/** A block's content whatever its fields' order, without the empty lists the editor adds. */
function contentOf(value: unknown): string {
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
      pieces.push({ source: before + token.raw, type: token.type });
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

/** The blocks of a piece, or a `source` block when they would not say the same again. */
function blocksOf(piece: { source: string; type: string }, definitions: string) {
  const { source, type } = piece;
  const markdown = source.trim() === "" ? "" : source.replace(/^\n+|\s+$/g, "");
  if (type !== "whole" && !/^ {0,3}\[\^[^\]]+\]:/m.test(markdown)) {
    const context = definitions && type !== "code" ? `\n\n${definitions}` : "";
    const blocks = markdownToBlocks(markdown + context);
    const exact = type === "code";
    const again = blocksToMarkdown(blocks);
    if (blocks.length && shows(again + context, exact) === shows(markdown + context, exact))
      return blocks.map((block) => ({ ...block, _key: newKey() }));
  }
  return [sourceBlock(markdown)];
}

/** Reads a Markdown file. */
export function readDocument(text: string): MarkdownDocument {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const body = text.replace(/\r\n/g, "\n");
  const properties = FRONT_MATTER.exec(body)?.[0] ?? "";
  const doc: MarkdownDocument = { text, blocks: [], pieces: [], read: new Map(), eol };
  const add = (source: string, blocks: PortableTextBlock[]) => {
    for (const block of blocks)
      doc.read.set(block._key, { piece: doc.pieces.length, content: contentOf(block) });
    doc.pieces.push({ source, keys: blocks.map((block) => block._key) });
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
  piece?: number;
}

/** Blocks as Markdown, the `source` blocks among them as they are. */
function write(blocks: readonly PortableTextBlock[]): string {
  const parts: string[] = [];
  let run: PortableTextBlock[] = [];
  const end = () => {
    const markdown = blocksToMarkdown(run).trimEnd();
    if (markdown.trim()) parts.push(markdown);
    run = [];
  };
  for (const block of blocks) {
    const source = asSource(block);
    if (!source) run.push(block);
    else {
      end();
      if (source.markdown?.trim()) parts.push(source.markdown);
    }
  }
  end();
  return parts.join("\n\n");
}

/** Puts back the pieces that aren't shown, each after the piece it followed. */
function withHidden(doc: MarkdownDocument, written: Written[]): Written[] {
  const out = [...written];
  doc.pieces.forEach((piece, i) => {
    if (piece.keys.length) return;
    let at = out.findLastIndex((w) => w.piece !== undefined && w.piece < i) + 1;
    // a definition whose neighbours are gone goes to the end, never above the properties
    if (at === 0 && i > 0) at = out.length;
    out.splice(at, 0, { source: piece.source, piece: i });
  });
  return out;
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
    const source = write(edited);
    // still in the place of the piece its first known block came from
    const piece = edited.map((b) => doc.read.get(b._key)?.piece).find((p) => p !== undefined);
    if (source) written.push({ source, ...(piece !== undefined ? { piece } : {}) });
    edited = [];
  };
  for (let i = 0; i < blocks.length; ) {
    const block = blocks[i] as PortableTextBlock;
    const index = doc.read.get(block._key)?.piece;
    const piece = index === undefined ? undefined : doc.pieces[index];
    const kept = piece?.keys.every((key, k) => {
      const at = blocks[i + k];
      return at?._key === key && contentOf(at) === doc.read.get(key)?.content;
    });
    if (piece && kept) {
      end();
      written.push({ source: piece.source, piece: index as number });
      i += piece.keys.length;
    } else {
      edited.push(block);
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
    if (i > 0 && !neighbours && !/\n[ \t]*\n$/.test(text)) text = `${text.trimEnd()}\n\n`;
    text += part.source;
  });
  // the file ends as it did when its last piece is the last one still, else with one newline
  if (parts.at(-1)?.source !== doc.pieces.at(-1)?.source) text = text.trimEnd();
  if (text && !text.endsWith("\n")) text += "\n";
  return doc.eol === "\n" ? text : text.replace(/\n/g, "\r\n");
}
