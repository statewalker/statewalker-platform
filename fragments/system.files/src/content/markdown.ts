// Markdown as a document: a section for each heading, its Portable Text through
// @portabletext/markdown; and blocks a reader of another format made, as Markdown.

import { markdownToPortableText, portableTextToMarkdown } from "@portabletext/markdown";
import MarkdownIt from "markdown-it";
import type { ContentBlock, ContentDocument } from "../api.js";
import { documentOf, type SectionSource, sectionKeys, Unreadable } from "./document.js";

type Blocks = Parameters<typeof portableTextToMarkdown>[0];

/** The longest run of backslashes in a line: the library's time grows with its square. */
const BACKSLASHES = /\\{1000}/;

/** Refuses text the library would be stuck on, in `blocks` or anything they hold. */
function checkText(blocks: readonly unknown[]): void {
  // it writes the spans of a block as one text
  let text = "";
  for (const block of blocks) {
    if (typeof block !== "object" || !block) continue;
    if ("text" in block && typeof block.text === "string") text += block.text;
    for (const value of Object.values(block)) if (Array.isArray(value)) checkText(value);
  }
  if (BACKSLASHES.test(text)) throw new Unreadable("too-large");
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
const parser = new MarkdownIt();
parser.core.ruler.enableOnly(["normalize", "block"]);
const normalize = parser.utils.normalizeReference;

interface Reference {
  href: string;
  title: string;
}

/** The lines defining the names `text` uses, which may be defined in another section. */
function definitionsOf(text: string, references: Record<string, Reference>): string {
  const names = new Set<string>();
  for (const [, name = ""] of text.matchAll(/\[((?:[^[\]\\]|\\.)+)\]/g))
    if (name.length < 1000) names.add(normalize(name));
  return [...names]
    .flatMap((name) => {
      const its = Object.hasOwn(references, name) ? references[name] : undefined;
      if (!its) return [];
      const title = its.title && ` "${its.title.replace(/["\\]/g, "\\$&")}"`;
      return [`[${name}]: <${its.href}>${title}\n`];
    })
    .join("");
}

/** The document of a Markdown text, its lines ending with "\n". Its sections are its source, letter
 * for letter; the properties at its top are in no block. */
export function markdownDocument(name: string, text: string): ContentDocument {
  const lines = text.split("\n");
  const properties = propertiesEnd(lines);
  const nextKey = sectionKeys();
  const env: { references?: Record<string, Reference> } = {};
  const tokens = parser.parse(lines.slice(properties).join("\n"), env);
  const sources: SectionSource[] = [];
  const open = (key: string, title: string, level: number, first: number, end: number) => {
    const source = lines.slice(first, end);
    if (key === "" && !source.some((l) => l.trim())) return;
    sources.push({
      key,
      title,
      level,
      place: { startLine: first + 1, endLine: end },
      markdown: () => source.join("\n").trimEnd(),
      blocks: (keyGenerator) => {
        const body = lines.slice(Math.max(first, properties), end).join("\n");
        const definitions = definitionsOf(body, env.references ?? {});
        return markdownToPortableText(definitions ? `${definitions}\n${body}` : body, {
          keyGenerator,
        }) as unknown as ContentBlock[];
      },
    });
  };
  let current = { key: "", title: name, level: 0, first: 0 };
  tokens.forEach((token, i) => {
    // a heading in a list or a quote is a part of it
    if (token.type !== "heading_open" || token.level > 0 || !token.map) return;
    const first = properties + token.map[0];
    open(current.key, current.title, current.level, current.first, first);
    const title = (tokens[i + 1]?.content ?? "").replace(/\s+/g, " ").trim();
    current = { key: nextKey(title), title, level: Number(token.tag.slice(1)), first };
  });
  open(current.key, current.title, current.level, current.first, lines.length);
  return documentOf(sources, () => text);
}
