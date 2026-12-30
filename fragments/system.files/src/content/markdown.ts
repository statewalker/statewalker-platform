// Markdown as a document: a section for each heading, its Portable Text through
// @portabletext/markdown; and blocks a reader of another format made, as Markdown.

import { markdownToPortableText, portableTextToMarkdown } from "@portabletext/markdown";
import MarkdownIt from "markdown-it";
import type { ContentBlock, ContentDocument } from "../api.js";
import { documentOf, type SectionSource, sectionKeys, Unreadable } from "./document.js";

type Blocks = Parameters<typeof portableTextToMarkdown>[0];

/** The library's time grows with the square of each run of backslashes: the most of their sum. */
const BACKSLASHES = 1_000_000;

/** Refuses text the library would be stuck on, in `blocks` or anything they hold. `sum`, of the
 * squares of the runs so far; answers it with these. */
function checkText(blocks: readonly unknown[], sum = 0): number {
  // it writes the spans of a block as one text
  let text = "";
  for (const block of blocks) {
    if (typeof block !== "object" || !block) continue;
    if ("text" in block && typeof block.text === "string") text += block.text;
    for (const value of Object.values(block)) if (Array.isArray(value)) sum = checkText(value, sum);
  }
  for (const [run] of text.matchAll(/\\{10,}/g)) sum += run.length ** 2;
  if (sum > BACKSLASHES) throw new Unreadable("too-large");
  return sum;
}

/** The Markdown of `blocks`, with no line end after it. */
export function blocksToMarkdown(blocks: readonly ContentBlock[]): string {
  if (!blocks.length) return "";
  checkText(blocks);
  try {
    return portableTextToMarkdown(blocks as unknown as Blocks).trimEnd();
  } catch (e) {
    // one line with hundreds of thousands of signs to escape is more than the library's stack holds
    if (e instanceof RangeError) throw new Unreadable("too-large");
    throw e;
  }
}

/** The end of the YAML properties at the top of `lines`, as a count of lines; 0 for none. */
function propertiesEnd(lines: readonly string[]): number {
  if (!/^---[ \t]*$/.test(lines[0] ?? "")) return 0;
  const end = lines.findIndex((line, i) => i > 0 && /^---[ \t]*$/.test(line));
  return end < 0 ? 0 : end + 1;
}

/** Finds the headings and the addresses links name, as the library's own parser does, and leaves
 * the rest of the text unread. */
const parser = new MarkdownIt({ html: true });
/** What the parser keeps of a text grows with its lines, and with the pieces it finds: a table
 * completes each of its rows. */
const MAX_LINES = 100_000;
const MAX_PIECES = 1_000_000;
/** Its time grows with the lines times the lists and quotes they are in. */
const MAX_DEPTH = 24;
parser.block.State = class extends parser.block.State {
  override push(...piece: Parameters<InstanceType<typeof parser.block.State>["push"]>) {
    if (this.tokens.length > MAX_PIECES || this.level > MAX_DEPTH)
      throw new Unreadable("too-large");
    return super.push(...piece);
  }
};
parser.core.ruler.enableOnly(["normalize", "block"]);
const normalize = parser.utils.normalizeReference;

interface Reference {
  href: string;
  title: string;
}

/** The most addresses given to the sections of a document, in letters. */
const MAX_ADDRESSES = 8_000_000;

/** What converting a document may cost. The library's time grows with the square of a paragraph's
 * signs, and with their number when they are in many paragraphs; a section takes a parser of its
 * own. */
const MAX_COST = 30_000_000;
const SECTION_COST = 6000;
/** The signs that may be Markdown or part of a link; a picture written in place is none. */
const costOf = (text: string) => {
  const own = text.replace(/(\(<?|=["'])data:[\w+/.-]{0,100};base64,[A-Za-z0-9+/=]*/g, "$1");
  const signs = own.match(/[\\*_~`[\]()<>:@/.!&]/g)?.length ?? 0;
  return signs * (signs + 100);
};

/** The lines defining the names `text` uses, which may be defined in another section. */
function definitionsOf(text: string, references: Record<string, Reference>): string {
  const names = new Set<string>();
  // a name defined here needs no more
  for (const [, name] of text.matchAll(
    /\\.|^ {0,3}\[(?:[^[\]\\]|\\.)+\]:|\[((?:[^[\]\\]|\\.)+)\]/gm,
  ))
    if (name && name.length < 1000) names.add(normalize(name));
  return [...names]
    .flatMap((name) => {
      const its = Object.hasOwn(references, name) ? references[name] : undefined;
      if (!its) return [];
      const title = its.title && ` "${its.title.replace(/["\\]/g, "\\$&")}"`;
      return [`[${name}]: <${its.href}>${title}\n`];
    })
    .join("");
}

type Token = ReturnType<typeof parser.parse>[number];

/** The lines `from` to `end` as one text, the paragraphs of a list's item one paragraph with a line
 * end between them: the library writes them with nothing in between. */
function itemsWhole(
  lines: readonly string[],
  tokens: readonly Token[],
  { from, end, properties }: { from: number; end: number; properties: number },
): string {
  const body = lines.slice(from, end);
  const open: string[] = [];
  tokens.forEach((token, i) => {
    if (token.nesting < 0) open.pop();
    const before = tokens[i - 3];
    if (
      token.type === "paragraph_open" &&
      open.at(-1) === "list_item_open" &&
      tokens[i - 1]?.type === "paragraph_close" &&
      before?.map &&
      token.map
    ) {
      const [last, first] = [properties + before.map[1] - 1, properties + token.map[0]].map(
        (line) => line - from,
      ) as [number, number];
      const between = body.slice(last + 1, first);
      // under a line of "=" the one before it would be a heading
      if (between.every((line) => !line?.trim()) && !/^\s*=+\s*$/.test(body[first] ?? "")) {
        body[last] = `${(body[last] ?? "").trimEnd()}\\`;
        for (let k = last + 1; k < first; k++) delete body[k];
      }
    }
    if (token.nesting > 0) open.push(token.type);
  });
  // `filter` skips the lines deleted
  return body.filter(() => true).join("\n");
}

/** `blocks` with the number of each item that something else than an item comes before, as
 * `start`: a list goes on after a paragraph or a piece of code. */
function numbered(blocks: ContentBlock[], tokens: readonly Token[]): ContentBlock[] {
  const numbers: (number | undefined)[] = [];
  const lists: { next: number | undefined }[] = [];
  for (const token of tokens) {
    if (token.type === "ordered_list_open")
      lists.push({ next: Number(token.attrGet("start") ?? 1) });
    else if (token.type === "bullet_list_open") lists.push({ next: undefined });
    else if (/_list_close$/.test(token.type)) lists.pop();
    else if (token.type === "list_item_open") {
      const list = lists.at(-1);
      numbers.push(list?.next);
      if (list?.next !== undefined) list.next++;
    }
  }
  const isItem = (block: ContentBlock | undefined) => typeof block?.listItem === "string";
  // an item that begins with something else than words is no item among the blocks
  if (blocks.filter(isItem).length !== numbers.length) return blocks;
  let n = 0;
  return blocks.map((block, i) => {
    const number = isItem(block) ? numbers[n++] : undefined;
    return number !== undefined && number !== 1 && !isItem(blocks[i - 1])
      ? { ...block, start: number }
      : block;
  });
}

/** The document of a Markdown text, its lines ending with "\n". Its sections are its source, letter
 * for letter; the properties at its top are in no block. */
export function markdownDocument(name: string, text: string): ContentDocument {
  const lines = text.split("\n");
  if (lines.length > MAX_LINES) throw new Unreadable("too-large");
  const properties = propertiesEnd(lines);
  const nextKey = sectionKeys();
  const env: { references?: Record<string, Reference> } = {};
  const tokens = parser.parse(lines.slice(properties).join("\n"), env);
  const sources: SectionSource[] = [];
  let given = 0;
  let cost = 0;
  let current = { key: "", title: name, level: 0, first: 0, token: 0 };
  /** The current section ends before line `end`, and before token `next`. */
  const close = (end: number, next: number) => {
    const { key, title, level, first, token } = current;
    const source = lines.slice(first, end);
    if (key === "" && !source.some((l) => l.trim())) return;
    sources.push({
      key,
      title,
      level,
      place: { startLine: first + 1, endLine: end },
      markdown: () => source.join("\n").trimEnd(),
      blocks: (keyGenerator) => {
        const from = Math.max(first, properties);
        const body = itemsWhole(lines, tokens.slice(token, next), { from, end, properties });
        const definitions = definitionsOf(body, env.references ?? {});
        given += definitions.length;
        cost += SECTION_COST;
        for (const { type, content } of tokens.slice(token, next))
          if (type === "inline") cost += costOf(content);
        if (given > MAX_ADDRESSES || cost > MAX_COST) throw new Unreadable("too-large");
        const blocks = markdownToPortableText(definitions ? `${definitions}\n${body}` : body, {
          keyGenerator,
        }) as unknown as ContentBlock[];
        return numbered(blocks, tokens.slice(token, next));
      },
    });
  };
  tokens.forEach((token, i) => {
    // a heading in a list or a quote is a part of it
    if (token.type !== "heading_open" || token.level > 0 || !token.map) return;
    const first = properties + token.map[0];
    close(first, i);
    const title = (tokens[i + 1]?.content ?? "").replace(/\s+/g, " ").trim();
    current = { key: nextKey(title), title, level: Number(token.tag.slice(1)), first, token: i };
  });
  close(lines.length, tokens.length);
  return documentOf(sources, () => text);
}
