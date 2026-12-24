// What the readers of Office formats make of a document: paragraphs and tables, light until their
// Portable Text is asked for. A document is untrusted: what is made of it is counted, and more
// than a document holds is refused.

import { type Archive, TooLarge } from "@statewalker/fragment.compare/archive";
import type { ContentBlock, ContentDocument, SectionPlace } from "@statewalker/system.files/api";
import {
  blocksToMarkdown,
  documentOf,
  MAX_CONTENT,
  MAX_TITLE,
  type SectionSource,
  sectionKeys,
} from "@statewalker/system.files/content";

export interface Span {
  text: string;
  /** `strong`, `em`, `strike-through`. */
  marks?: string[];
  href?: string;
}
export interface Paragraph {
  spans: Span[];
  /** 1 to 6 for a heading. */
  heading?: number;
  list?: "bullet" | "number";
  /** The list's level, from 1. */
  level?: number;
  quote?: boolean;
}
export interface Table {
  /** Rows of cells of paragraphs. */
  rows: Paragraph[][][];
}
export type Item = Paragraph | Table;
const isTable = (item: Item): item is Table => "rows" in item;

/** The most paragraphs, runs and cells read from one document, and tables one inside another. */
export const LIMIT = { items: 200_000, tables: 50 };

/** Counts what is made of a document, and refuses too much; `limited` false, for what is counted
 * elsewhere. */
export class Budget {
  #items = 0;
  #text = 0;
  readonly #limited: boolean;
  constructor(limited = true) {
    this.#limited = limited;
  }
  /** One more paragraph, run or cell, or `n` of them. */
  item(n = 1): void {
    this.#items += n;
    if (this.#limited && this.#items > LIMIT.items) throw new TooLarge();
  }
  text(size: number): void {
    this.#text += size;
    if (this.#limited && this.#text > MAX_CONTENT) throw new TooLarge();
  }
}

/** What a reader is given. */
export interface Source {
  archive: Archive;
  budget: Budget;
  /** The file's name. */
  name: string;
}

export const textOf = (p: Paragraph) =>
  p.spans
    .map((s) => s.text)
    .join("")
    .replace(/\s+/g, " ")
    .trim();

/** Paragraphs being read. One may stand inside another (a text box in a line of text), so the open
 * ones are a stack; each is handed to `done` when it ends, unless it is empty. */
export class Paragraphs {
  readonly #open: Paragraph[] = [];
  readonly #budget: Budget;
  constructor(budget: Budget) {
    this.#budget = budget;
  }
  get now(): Paragraph | undefined {
    return this.#open.at(-1);
  }
  start(): Paragraph {
    this.#budget.item();
    const p: Paragraph = { spans: [] };
    this.#open.push(p);
    return p;
  }
  add(text: string, marks: string[] = [], href?: string): void {
    const p = this.now;
    if (!p || !text) return;
    this.#budget.text(text.length);
    const last = p.spans.at(-1);
    // Word cuts a word into runs wherever it was edited
    if (last && last.href === href && (last.marks ?? []).join() === marks.join()) {
      last.text += text;
      return;
    }
    this.#budget.item();
    // written out for each span
    this.#budget.text(href?.length ?? 0);
    p.spans.push({
      text,
      ...(marks.length ? { marks } : {}),
      ...(href ? { href } : {}),
    });
  }
  /** The paragraph that ends, if it says something. */
  end(): Paragraph | undefined {
    const p = this.#open.pop();
    return p && textOf(p) ? p : undefined;
  }
}

/** `marks` with one more. */
export const marked = (marks: string[], mark: string) =>
  marks.includes(mark) ? marks : [...marks, mark];

/** The address of a link a reader may follow; none for a script's, or for one no page has. */
export const linkOf = (href: string | undefined) =>
  href && href.length <= 2000 && /^(https?:|mailto:|#)/i.test(href) ? href : undefined;

function paragraphBlock(p: Paragraph, key: () => string): ContentBlock {
  const _key = key();
  const markDefs: ContentBlock[] = [];
  const children = p.spans.map(({ text, marks = [], href }) => {
    const all = [...marks];
    if (href) {
      const link = key();
      markDefs.push({ _type: "link", _key: link, href });
      all.push(link);
    }
    return { _type: "span", _key: key(), text, marks: all };
  });
  return {
    _type: "block",
    _key,
    style: p.heading ? `h${p.heading}` : p.quote ? "blockquote" : "normal",
    ...(p.list ? { listItem: p.list, level: p.level ?? 1 } : {}),
    markDefs,
    children,
  };
}

/** The Portable Text of `items`. */
export const blocksOf = (items: readonly Item[], key: () => string): ContentBlock[] =>
  items.map((item) => {
    if (!isTable(item)) return paragraphBlock(item, key);
    return {
      _type: "table",
      _key: key(),
      headerRows: 1,
      rows: item.rows.map((cells) => ({
        _type: "row",
        _key: key(),
        cells: cells.map((value) => ({
          _type: "cell",
          _key: key(),
          value: value.map((p) => paragraphBlock({ spans: p.spans }, key)),
        })),
      })),
    };
  });

/** A section made of `items`. */
export function sectionOf(
  section: { key: string; title: string; level: number; place: SectionPlace },
  items: readonly Item[],
): SectionSource {
  return {
    ...section,
    blocks: (key) => blocksOf(items, key),
    markdown() {
      let n = 0;
      return blocksToMarkdown(blocksOf(items, () => `${n++}`));
    },
  };
}

/** The document of a text: a section for each of its headings. */
export function byHeadings(name: string, items: readonly Item[]): ContentDocument {
  const nextKey = sectionKeys();
  const sections: SectionSource[] = [];
  let head = { key: "", title: name, level: 0, place: {} };
  let body: Item[] = [];
  const close = () => {
    if (body.length) sections.push(sectionOf(head, body));
  };
  for (const item of items) {
    if (!isTable(item) && item.heading) {
      close();
      const title = textOf(item).slice(0, MAX_TITLE);
      head = { key: nextKey(title), title, level: item.heading, place: {} };
      body = [];
    }
    body.push(item);
  }
  close();
  return documentOf(sections);
}

/** Tables being read, one inside another. A table in a cell gives the cell its text: Markdown has no
 * place for more. */
export class Tables {
  readonly #open: { table: Table; row?: Paragraph[][]; cell?: Paragraph[] }[] = [];
  readonly #budget: Budget;
  constructor(budget: Budget) {
    this.#budget = budget;
  }
  start(): void {
    if (this.#open.length >= LIMIT.tables) throw new TooLarge();
    this.#open.push({ table: { rows: [] } });
  }
  row(): void {
    const t = this.#open.at(-1);
    if (!t) return;
    this.#budget.item();
    t.row = [];
    t.table.rows.push(t.row);
  }
  cell(): void {
    const t = this.#open.at(-1);
    if (!t?.row) return;
    this.#budget.item();
    t.cell = [];
    t.row.push(t.cell);
  }
  /** The open cell is as wide as `columns`: empty ones follow it. */
  span(columns: number): void {
    const row = this.#open.at(-1)?.row;
    // Word allows 63
    for (let i = 1; row && i < Math.min(columns, 63); i++) {
      this.#budget.item();
      row.push([]);
    }
  }
  /** Puts `p` in the open cell; false when there is none. */
  put(p: Paragraph): boolean {
    for (let i = this.#open.length - 1; i >= 0; i--) {
      const cell = this.#open[i]?.cell;
      if (cell) {
        cell.push(p);
        return true;
      }
    }
    return false;
  }
  endCell(): void {
    const t = this.#open.at(-1);
    if (t) t.cell = undefined;
  }
  /** The table that ends, its rows of one length; none for one inside another, or an empty one. */
  end(): Table | undefined {
    const t = this.#open.pop();
    if (!t) return undefined;
    const rows = t.table.rows.filter((row) => row.some((cell) => cell.length));
    if (!rows.length) return undefined;
    if (this.#open.length) {
      for (const p of rows.flat(2)) this.put(p);
      return undefined;
    }
    let width = 0;
    for (const row of rows) width = Math.max(width, row.length);
    for (const row of rows) {
      this.#budget.item(width - row.length);
      while (row.length < width) row.push([]);
    }
    return { rows };
  }
}
