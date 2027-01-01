// What a Markdown text is read as, for the files made of it.

import type { ContentBlock } from "@statewalker/system.files/api";
import { markdownDocument } from "@statewalker/system.files/content";

export interface Span {
  _type: string;
  text?: string;
  marks?: string[];
  src?: string;
  alt?: string;
}
export const listOf = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);

export const blocksOf = (markdown: string): ContentBlock[] =>
  markdownDocument("", markdown.replace(/\r\n?/g, "\n")).blocks();

export const spansOf = (block: ContentBlock) => listOf<Span>(block.children);
/** The words of a paragraph; a picture is told by its text. */
export const wordsOf = (block: ContentBlock): string =>
  spansOf(block)
    .map((s) => (s._type === "image" ? (s.alt ?? "") : (s.text ?? "")))
    .join("");

/** 0 for no heading. */
export const headingOf = (block: ContentBlock) =>
  block._type === "block" && !block.listItem
    ? Number(/^h([1-6])$/.exec(String(block.style))?.[1] ?? 0)
    : 0;

/** The blocks inside a call-out. */
export const insideOf = (block: ContentBlock) => listOf<ContentBlock>(block.content ?? block.value);

export interface Cell {
  value: ContentBlock[];
}
/** A table's rows, each as wide as the widest, and how many of them are its head. */
export function tableOf(block: ContentBlock): {
  rows: Cell[][];
  heads: number;
  sides: (string | null)[];
} {
  const rows = listOf<{ cells?: unknown }>(block.rows).map((r) => listOf<Cell>(r.cells));
  const columns = Math.max(1, ...rows.map((r) => r.length));
  return {
    rows: rows.map((row) =>
      Array.from({ length: columns }, (_, i) => ({ value: listOf<ContentBlock>(row[i]?.value) })),
    ),
    heads: Number(block.headerRows) || 0,
    sides: listOf<string | null>(block.alignment),
  };
}

/** The address outside a mark of a paragraph links to. */
export function linksOf(block: ContentBlock): Map<string, string> {
  const marks = listOf<{ _key: string; href?: string }>(block.markDefs);
  return new Map(
    marks.flatMap(({ _key, href }) =>
      href && /^(https?:|mailto:)/i.test(href) ? [[_key, href] as const] : [],
    ),
  );
}

/** What a file leaves out, each thing named once. */
export class Left {
  readonly all: string[] = [];
  add(what: string): void {
    if (!this.all.includes(what)) this.all.push(what);
  }
  picture(src: string, why: string): void {
    this.add(`the picture ${src.startsWith("data:") ? "in the text" : src} (${why})`);
  }
}

/** How wide a text is, in letters: those of Chinese, Japanese and Korean take two places. */
export const widthOf = (text: string) =>
  text.length +
  (text.match(/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60]/g)
    ?.length ?? 0);
