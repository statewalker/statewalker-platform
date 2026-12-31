// HTML, a page's or an e-book chapter's, as paragraphs, lists, tables and code: read once, tag by
// tag, with no DOM, on every host. The text is untrusted: what is made of it is counted, and more
// than a document holds is refused.

import type { ContentBlock } from "@statewalker/system.files/api";
import { MAX_CONTENT, Unreadable } from "@statewalker/system.files/content";
import { Parser } from "htmlparser2";

interface Span {
  text: string;
  /** `strong`, `em`, `strike-through`, `code`. */
  marks: readonly string[];
  href?: string;
}
export interface Paragraph {
  kind: "paragraph";
  spans: Span[];
  /** 1 to 6 for a heading. */
  heading?: number;
  list?: "bullet" | "number";
  /** The list's level, from 1. */
  level?: number;
  quote?: boolean;
}
type Cell = Paragraph[];
export type Item =
  | Paragraph
  | { kind: "code"; code: string; language?: string }
  | { kind: "table"; rows: Cell[][] }
  | { kind: "rule" };

/** The most tags read of one document, and how deep one is in others. */
export const LIMIT = { tags: 300_000, depth: 400 };

/** Counts what is read of a document, and refuses too much. One for all its parts. */
export class Budget {
  #tags = 0;
  #text = 0;
  tag(depth: number): void {
    if (++this.#tags > LIMIT.tags || depth > LIMIT.depth) throw new Unreadable("too-large");
  }
  text(size: number): void {
    this.#text += size;
    if (this.#text > MAX_CONTENT) throw new Unreadable("too-large");
  }
}

export interface ReadOptions {
  budget: Budget;
  /** The address a link is relative to; without one, only whole addresses are links. */
  base?: string;
  /** Leaves out what is around a page's text: its menus, header, footer and asides. */
  main?: boolean;
  /** Called at each element: a reader's own limits. */
  tick?: () => void;
  /** Titles of the parts that begin at an element, by its id. */
  parts?: ReadonlyMap<string, { title: string; level: number }>;
}

/** Holds nothing to read, or nothing that can be read here. */
const NEVER = new Set(
  "script style template noscript head svg canvas audio video object iframe select button textarea dialog".split(
    " ",
  ),
);
const AROUND = new Set("nav header footer aside form".split(" "));
const BLOCKS = new Set(
  "address article aside blockquote body caption center dd details div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr html legend li main nav ol p pre section summary table tbody td tfoot th thead tr ul".split(
    " ",
  ),
);
const MARKS: Record<string, string> = {
  b: "strong",
  strong: "strong",
  i: "em",
  em: "em",
  cite: "em",
  dfn: "em",
  s: "strike-through",
  del: "strike-through",
  strike: "strike-through",
  code: "code",
  kbd: "code",
  samp: "code",
  tt: "code",
};

interface Table {
  rows: Cell[][];
  cell?: Cell;
}

/** An open element: what it says of the text in it, its own and that of those around it. */
interface Open {
  name: string;
  skip: boolean;
  marks: readonly string[];
  href?: string;
  heading?: number;
  quote?: boolean;
  /** The lists it is in, the inner one last. */
  lists: readonly ("bullet" | "number")[];
  /** The list item it is in, and its paragraph once there is one. */
  item?: { paragraph?: Paragraph };
  /** The code it is in. */
  code?: { text: string; language?: string };
  table?: Table;
}

/** The address of a link a reader may follow: a page's or a mail's, whole. */
function linkOf(href: string | undefined, base: string | undefined): string | undefined {
  if (!href || href.length > 2000 || href.trimStart().startsWith("#")) return undefined;
  const url = URL.parse(href, base);
  return url && /^(https?|mailto):$/.test(url.protocol) ? url.href : undefined;
}

export const textOf = (p: Paragraph) =>
  p.spans
    .map((s) => s.text)
    .join("")
    .replace(/\s+/g, " ")
    .trim();

/** The spaces at the ends of a marked text, or a link's, are not marked: Markdown takes `**so **`
 * for signs. */
function apart(span: Span): Span[] {
  if (!span.marks.length && !span.href) return [span];
  const text = span.text.trim();
  const at = span.text.indexOf(text);
  const plain = (text: string): Span[] => (text ? [{ text, marks: [] }] : []);
  return text
    ? [
        ...plain(span.text.slice(0, at)),
        { ...span, text },
        ...plain(span.text.slice(at + text.length)),
      ]
    : plain(span.text);
}

/** `spans` without the spaces around them, and one alone where several met. */
function trimmed(spans: readonly Span[]): Span[] {
  // (each text in its pieces until the end: joined at every step, many short ones take minutes)
  const joined: (Omit<Span, "text"> & { pieces: string[] })[] = [];
  let ends = "\n";
  for (const { text, marks, href } of spans.flatMap(apart)) {
    const own =
      text === "\n" ? text : /\s$/.test(ends) && text.startsWith(" ") ? text.slice(1) : text;
    if (!own) continue;
    const last = joined.at(-1);
    // a space or a line end before a line end says nothing
    if (own === "\n" && last && ends.endsWith(" "))
      last.pieces[last.pieces.length - 1] = ends.slice(0, -1);
    ends = own;
    if (last && last.href === href && last.marks.join() === marks.join()) last.pieces.push(own);
    else joined.push({ pieces: [own], marks, ...(href ? { href } : {}) });
  }
  const said = joined.map(({ pieces, ...span }): Span => ({ ...span, text: pieces.join("") }));
  const out = said.slice(
    said.findIndex(({ text }) => text.trim()),
    said.findLastIndex(({ text }) => text.trim()) + 1,
  );
  const [first, last] = [out[0], out.at(-1)];
  if (first) first.text = first.text.trimStart();
  if (last) last.text = last.text.trimEnd();
  return out.filter((s) => s.text);
}

const LANGUAGE = /(?:^|\s)(?:language|lang|highlight-source)-([\w+#.-]{1,30})/;

/** What `html` says, in its order. */
export function itemsOf(html: string, options: ReadOptions): Item[] {
  const { budget, base, main, tick, parts } = options;
  const found: Item[] = [];
  const open: Open[] = [{ name: "", skip: false, marks: [], lists: [] }];
  const now = () => open[open.length - 1] as Open;
  let spans: Span[] = [];
  let part: { title: string; level: number } | undefined;

  const put = (item: Item) => {
    const { table } = now();
    if (!table) found.push(item);
    // a cell holds paragraphs alone; what is between cells is the page's mistake, and is left out
    else if (item.kind === "paragraph") table.cell?.push({ ...item, heading: undefined });
    else if (item.kind === "code")
      table.cell?.push({
        kind: "paragraph",
        spans: [{ text: item.code.replace(/\s+/g, " ").trim(), marks: ["code"] }],
      });
  };
  /** The text read since the last block is a paragraph of the element now open. */
  const flush = () => {
    if (!spans.length) return;
    const own = trimmed(spans);
    spans = [];
    if (!own.length) return;
    const { heading, quote, lists, item } = now();
    const paragraph: Paragraph = { kind: "paragraph", spans: own };
    if (part && !now().table) {
      const { title, level } = part;
      part = undefined;
      // the part's title, written as a plain paragraph, is its heading
      if (!heading && textOf(paragraph).toLowerCase() === title.toLowerCase()) {
        put({ ...paragraph, heading: level });
        return;
      }
      if (!heading) put({ kind: "paragraph", spans: [{ text: title, marks: [] }], heading: level });
    }
    if (heading) paragraph.heading = heading;
    else if (item && lists.length) {
      const before = item.paragraph;
      // the second paragraph of a list's item is another line of it
      if (before && !now().table && found.at(-1) === before) {
        before.spans.push({ text: "\n", marks: [] }, ...own);
        return;
      }
      if (!before) {
        paragraph.list = lists.at(-1);
        paragraph.level = lists.length;
        item.paragraph = paragraph;
      }
    } else if (quote) paragraph.quote = true;
    put(paragraph);
  };
  const text = (words: string) => {
    const { skip, code, marks, href } = now();
    if (skip) return;
    budget.text(words.length);
    if (code) {
      code.text += words;
      return;
    }
    const said = words.replace(/[\u00ad\u200b\ufeff]/g, "").replace(/[\s\u00a0]+/g, " ");
    if (said) spans.push({ text: said, marks, ...(href ? { href } : {}) });
  };

  const parser = new Parser(
    {
      onopentag(name, attributes) {
        tick?.();
        budget.tag(open.length);
        const outer = now();
        const skip =
          outer.skip ||
          NEVER.has(name) ||
          (main === true && AROUND.has(name)) ||
          "hidden" in attributes;
        const inner: Open = { ...outer, name, skip };
        if (!skip) {
          if (BLOCKS.has(name) && !outer.code) flush();
          const id = attributes.id ?? (name === "a" ? attributes.name : undefined);
          if (id) part = parts?.get(id) ?? part;
          const mark = MARKS[name];
          const level = /^h([1-6])$/.exec(name)?.[1];
          if (level) inner.heading = Number(level);
          else if (mark && !outer.marks.includes(mark)) inner.marks = [...outer.marks, mark];
          else if (name === "a") {
            inner.href = linkOf(attributes.href, base) ?? outer.href;
            budget.text(inner.href?.length ?? 0);
          } else if (name === "blockquote") inner.quote = true;
          else if (name === "ul" || name === "ol")
            inner.lists = [...outer.lists, name === "ol" ? "number" : "bullet"];
          else if (name === "li") inner.item = {};
          else if (name === "br") {
            if (outer.code) outer.code.text += "\n";
            else spans.push({ text: "\n", marks: [] });
          } else if (name === "hr") put({ kind: "rule" });
          else if (name === "pre" && !outer.code) inner.code = { text: "" };
          else if (name === "table") {
            inner.table = { rows: [] };
            inner.item = undefined;
          } else if (outer.table && name === "tr") {
            outer.table.cell = undefined;
            outer.table.rows.push([]);
          } else if (outer.table && (name === "td" || name === "th")) {
            const cell: Cell = [];
            const row = outer.table.rows.at(-1);
            row?.push(cell);
            outer.table.cell = row && cell;
            for (let i = 1; row && i < Math.min(Number(attributes.colspan) || 1, 50); i++) {
              budget.tag(0);
              row.push([]);
            }
          }
          const { code } = inner;
          if (code && (name === "pre" || name === "code"))
            code.language ??= LANGUAGE.exec(attributes.class ?? "")?.[1];
        }
        open.push(inner);
      },
      ontext: text,
      onclosetag(name) {
        const closed = now();
        if (closed.skip) {
          open.pop();
          return;
        }
        if (BLOCKS.has(name) && !(closed.code && name !== "pre")) flush();
        open.pop();
        const outer = now();
        if (closed.code && !outer.code) {
          const { text: code, language } = closed.code;
          const own = code.replace(/^\n+/, "").trimEnd();
          if (own) put({ kind: "code", code: own, ...(language ? { language } : {}) });
        } else if (name === "table" && closed.table) endTable(closed.table);
      },
    },
    // an XHTML chapter's `<a id="x"/>` and CDATA too; a name such as `&eacute;` is known in both
    { decodeEntities: true, recognizeSelfClosing: true, recognizeCDATA: true },
  );
  const endTable = ({ rows }: Table) => {
    const said = rows.filter((row) => row.some((cell) => cell.length));
    let width = 0;
    for (const row of said) width = Math.max(width, row.length);
    // a table inside another gives its cell its text; one of a single column places the page's text
    if (now().table || width < 2) {
      for (const paragraph of said.flat(2)) put(paragraph);
      return;
    }
    for (const row of said)
      while (row.length < width) {
        budget.tag(0);
        row.push([]);
      }
    put({ kind: "table", rows: said });
  };
  // cut where the parser's own work could be long: a time is looked at between the pieces
  for (let at = 0; at < html.length; at += 65_536) {
    tick?.();
    parser.write(html.slice(at, at + 65_536));
  }
  parser.end();
  flush();
  return found;
}

const LINK = "link";
function paragraphBlock(p: Paragraph, key: () => string): ContentBlock {
  const _key = key();
  const markDefs: ContentBlock[] = [];
  const children = p.spans.map(({ text, marks, href }) => {
    const all = [...marks];
    if (href) {
      const link = key();
      markDefs.push({ _type: LINK, _key: link, href });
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
    if (item.kind === "paragraph") return paragraphBlock(item, key);
    if (item.kind === "rule") return { _type: "horizontal-rule", _key: key() };
    if (item.kind === "code")
      return { _type: "code", _key: key(), code: item.code, language: item.language };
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
          value: value.map((p) => paragraphBlock({ kind: "paragraph", spans: p.spans }, key)),
        })),
      })),
    };
  });
