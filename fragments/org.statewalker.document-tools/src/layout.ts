// A text as pages: its blocks as what pdfmake lays out.

import type { ContentBlock } from "@statewalker/system.files/api";
import type { Paper } from "./job.js";
import type { Written } from "./letters.js";

/** What pdfmake is given: an element of a page. */
export type Node = Record<string, unknown>;

interface Span {
  _type: string;
  text?: string;
  marks?: string[];
  src?: string;
  alt?: string;
}
const listOf = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);

/** In points: the pages, and the room for a text on them. */
const SIZES: Record<Paper, [number, number]> = { a4: [595.28, 841.89], letter: [612, 792] };
const MARGINS = { side: 62, top: 62, bottom: 66 };
const INDENT = 20;
/** What a point of the screen is on paper. */
const PIXEL = 0.75;
const SIZE = 10.5;
const MONO = { font: "RobotoMono", bold: false, italics: false };
const GRAY = "#5b6470";
const LINE = "#d5d9df";
const LINK = "#1a56c4";
const PAPER = "#f4f5f7";
const HEADINGS = [21, 16, 13, 11.5, 10.5, 10.5];

export interface Picture {
  /** Its name for pdfmake. */
  name: string;
  width: number;
  height: number;
}
export interface Layout {
  paper: Paper;
  title: string;
  /** What is over a table of contents, when there is to be one. */
  contents?: string;
  /** Each heading of the first level begins a new page. */
  chapters: boolean;
  /** A picture that can be drawn, or why not. */
  picture(src: string): Picture | string;
  /** A text as the fonts can write it: in pieces, `mono` those only the other one has. */
  written(text: string, mono: boolean): Written[];
  left(what: string): void;
}

/** What a heading is called in an address: as GitHub writes it. */
export const slugOf = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
const decoded = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

const spansOf = (block: ContentBlock) => listOf<Span>(block.children);
/** The words of a paragraph; a picture is told by its text. */
export const wordsOf = (block: ContentBlock): string =>
  spansOf(block)
    .map((s) => (s._type === "image" ? (s.alt ?? "") : (s.text ?? "")))
    .join("");
const headingOf = (block: ContentBlock) =>
  block._type === "block" && !block.listItem
    ? Number(/^h([1-6])$/.exec(String(block.style))?.[1] ?? 0)
    : 0;

/** The text, cut where a heading of the first level begins. */
function chaptersOf(blocks: readonly ContentBlock[]): ContentBlock[][] {
  const chapters: ContentBlock[][] = [[]];
  for (const block of blocks) {
    if (headingOf(block) === 1) chapters.push([]);
    chapters.at(-1)?.push(block);
  }
  return chapters.filter((its) => its.length);
}

/** The document that pdfmake makes a PDF of. */
export function laidOut(blocks: readonly ContentBlock[], layout: Layout): Node {
  const [pageWidth, pageHeight] = SIZES[layout.paper];
  const room = pageWidth - 2 * MARGINS.side;
  const high = pageHeight - MARGINS.top - MARGINS.bottom;
  const content: Node[] = [];
  const write = (text: string) =>
    layout.written(text, false).map(({ text, mono }) => ({ text, ...(mono ? MONO : {}) }));
  if (layout.contents)
    content.push({
      toc: {
        title: {
          text: write(layout.contents),
          fontSize: HEADINGS[1],
          bold: true,
          margin: [0, 0, 0, 10],
        },
        textMargin: [0, 2, 0, 2],
      },
    });
  for (const [number, its] of (layout.chapters ? chaptersOf(blocks) : [blocks]).entries()) {
    const nodes = new Chapter(layout, number, room, high).blocks(its);
    const [first] = nodes;
    if (first && content.length) first.pageBreak = "before";
    content.push(...nodes);
  }
  return {
    pageSize: { width: pageWidth, height: pageHeight },
    pageMargins: [MARGINS.side, MARGINS.top, MARGINS.side, MARGINS.bottom],
    info: { title: layout.title, producer: "StateWalker", creator: "StateWalker" },
    defaultStyle: { font: "Roboto", fontSize: SIZE, lineHeight: 1.3 },
    content: content.length ? content : [{ text: " " }],
    footer: (page: number, pages: number) =>
      pages > 1
        ? {
            text: `${page} / ${pages}`,
            alignment: "center",
            color: GRAY,
            fontSize: 8.5,
            margin: [0, 26, 0, 0],
          }
        : undefined,
    // a heading doesn't stand alone at the end of a page
    pageBreakBefore: (
      node: { headlineLevel?: number; startPosition?: { top: number } },
      on: { getFollowingNodesOnPage(): unknown[] },
    ) =>
      Boolean(node.headlineLevel) &&
      ((node.startPosition?.top ?? 0) > MARGINS.top + high - 60 ||
        !on.getFollowingNodesOnPage().length) &&
      (node.startPosition?.top ?? 0) > MARGINS.top + 1,
  };
}

/** A part of the text whose links find their headings in it. */
class Chapter {
  readonly #slugs = new Map<string, number>();
  /** The headings over the present one, for the bookmarks. */
  readonly #over: { level: number; id: string }[] = [];
  #ids = 0;
  /** The letters of a table of many columns are smaller. */
  #size = SIZE;
  /** The ids of the headings, by what links call them. */
  #known = new Map<string, string>();

  constructor(
    readonly layout: Layout,
    readonly number: number,
    readonly room: number,
    readonly high: number,
  ) {}

  /** The name of a heading, told from one of the same name before it. */
  #slug(words: string, used: Map<string, number>) {
    const slug = slugOf(words);
    let before = used.get(slug) ?? 0;
    let its = before ? `${slug}-${before}` : slug;
    // another heading may have that very name
    while (used.has(its)) its = `${slug}-${++before}`;
    used.set(slug, before + 1);
    if (its !== slug) used.set(its, 1);
    return its;
  }

  #newId = () => `h${this.number}-${this.#ids++}`;

  #heading(words: string, level: number, text: unknown[]): Node {
    const id = this.#known.get(this.#slug(words, this.#slugs)) ?? this.#newId();
    while ((this.#over.at(-1)?.level ?? 0) >= level) this.#over.pop();
    const parent = this.#over.at(-1)?.id;
    this.#over.push({ level, id });
    const size = HEADINGS[level - 1] ?? SIZE;
    return {
      text,
      id,
      fontSize: size,
      bold: true,
      lineHeight: 1.15,
      headlineLevel: level,
      margin: [0, level < 3 ? 16 : 12, 0, 5],
      ...(words.trim()
        ? {
            outline: true,
            outlineText: words.trim().slice(0, 200),
            ...(parent ? { outlineParentId: parent } : {}),
            ...(this.layout.contents && level < 4
              ? { tocItem: true, tocMargin: [(level - 1) * 14, 0, 0, 0], tocStyle: {} }
              : {}),
          }
        : {}),
    };
  }

  blocks(blocks: readonly ContentBlock[]): Node[] {
    const used = new Map<string, number>();
    for (const block of blocks)
      if (headingOf(block)) this.#known.set(this.#slug(wordsOf(block), used), this.#newId());
    return this.#blocks(blocks, this.room);
  }

  #blocks(blocks: readonly ContentBlock[], room: number): Node[] {
    const made: Node[] = [];
    /** The number of the last item of each level, of the list it is in. */
    let counts: number[] = [];
    for (const block of blocks) {
      if (typeof block.listItem === "string") {
        made.push(this.#item(block, counts, room));
        continue;
      }
      counts = [];
      made.push(...this.#block(block, room));
    }
    return made;
  }

  #block(block: ContentBlock, room: number): Node[] {
    switch (block._type) {
      case "block": {
        const level = headingOf(block);
        if (level) {
          return [this.#heading(wordsOf(block), level, this.#texts(block))];
        }
        if (block.style === "blockquote")
          return [beside(this.#paragraph(block, room - INDENT), LINE, { color: GRAY })];
        return this.#paragraph(block, room);
      }
      case "image":
        return [this.#picture(block as unknown as Span, room)];
      case "table":
        return [this.#table(block, room)];
      case "code":
        return [this.#code(String(block.code ?? ""))];
      case "horizontal-rule":
        return [
          {
            canvas: [
              { type: "line", x1: 0, y1: 0, x2: room, y2: 0, lineWidth: 0.7, lineColor: LINE },
            ],
            margin: [0, 8, 0, 10],
          },
        ];
      case "callout": {
        const inside = listOf<ContentBlock>(block.content ?? block.value).map((b) =>
          b.style === "blockquote" ? { ...b, style: "normal" } : b,
        );
        return [beside(this.#blocks(inside, room - INDENT), LINK, {})];
      }
      case "html": {
        const words = shownOf(String(block.html ?? block.value ?? ""));
        return words
          ? [{ text: this.#text({ _type: "span", text: words }, new Map()), margin: [0, 0, 0, 7] }]
          : [];
      }
      default:
        this.layout.left(`a piece of ${block._type}`);
        return [];
    }
  }

  /** A paragraph; its pictures stand under one another, between its words. */
  #paragraph(block: ContentBlock, room: number): Node[] {
    const made: Node[] = [];
    let text: Node[] = [];
    const flush = () => {
      if (text.length) made.push({ text, margin: [0, 0, 0, 7] });
      text = [];
    };
    const links = this.#links(block);
    for (const span of spansOf(block)) {
      if (span._type !== "image") text.push(...this.#text(span, links));
      else {
        flush();
        made.push(this.#picture(span, room));
      }
    }
    flush();
    return made.length ? made : [{ text: " ", margin: [0, 0, 0, 7] }];
  }

  #links(block: ContentBlock) {
    return new Map(
      listOf<{ _key: string; href?: string }>(block.markDefs).map((d) => [d._key, d.href ?? ""]),
    );
  }
  #texts(block: ContentBlock): Node[] {
    const links = this.#links(block);
    return spansOf(block).flatMap((span) =>
      this.#text(span._type === "image" ? { ...span, text: span.alt ?? "" } : span, links, true),
    );
  }
  #text({ text = "", marks = [] }: Span, links: Map<string, string>, headed = false): Node[] {
    const href = marks.map((m) => links.get(m)).find((h) => h !== undefined);
    const id = href?.startsWith("#")
      ? this.#known.get(decoded(href.slice(1)).toLowerCase())
      : undefined;
    const to = id
      ? { linkToDestination: id, color: LINK }
      : /^(https?:|mailto:)/i.test(href ?? "")
        ? { link: href, color: LINK, decoration: "underline", decorationColor: "#9db8ea" }
        : {};
    const code = marks.includes("code");
    const look = {
      ...(marks.includes("strong") ? { bold: true } : {}),
      ...(marks.includes("em") ? { italics: true } : {}),
      ...(marks.includes("strike-through") ? { decoration: "lineThrough" } : {}),
      ...(marks.includes("underline") ? { decoration: "underline" } : {}),
      ...(code ? { background: PAPER } : {}),
      ...to,
    };
    return this.layout.written(text, code).map(({ text, mono }) => ({
      text,
      ...look,
      // its letters are wider
      ...(mono ? { ...MONO, ...(headed ? {} : { fontSize: this.#size * 0.9 }) } : {}),
    }));
  }

  #item(block: ContentBlock, counts: number[], room: number): Node {
    const level = Math.min(Math.max(Number(block.level) || 1, 1), 9);
    counts.length = Math.min(counts.length, level);
    const before = (level - 1) * INDENT;
    let mark: Node;
    if (block.listItem === "number") {
      const count = counts[level - 1];
      const now = count === undefined || block.start ? Number(block.start) || 1 : count + 1;
      counts[level - 1] = now;
      mark = { text: `${now}.`, alignment: "right", margin: [0, 0, 5, 0] };
    } else if (block.listItem === "task") mark = box(block.checked === true);
    else mark = { text: level % 2 ? "•" : "–", alignment: "right", margin: [0, 0, 6, 0] };
    const width = room - before - INDENT;
    return {
      columns: [
        { ...mark, width: INDENT },
        { stack: this.#paragraph(block, width).map(tight), width },
      ],
      margin: [before, 0, 0, 3],
    };
  }

  #code(code: string): Node {
    const lines = code.replace(/\n$/, "").split("\n");
    return {
      table: {
        widths: ["*"],
        body: lines.map((line) => [
          {
            text: this.layout.written(line.replace(/\t/g, "    ") || " ", true).map((its) => ({
              text: its.text,
              font: its.mono ? "RobotoMono" : "Roboto",
            })),
            fontSize: 8.5,
            lineHeight: 1.2,
            preserveLeadingSpaces: true,
            fillColor: PAPER,
          },
        ]),
      },
      layout: {
        hLineWidth: () => 0,
        vLineWidth: () => 0,
        paddingTop: (row: number) => (row ? 0 : 6),
        paddingBottom: (row: number) => (row === lines.length - 1 ? 6 : 0),
        paddingLeft: () => 8,
        paddingRight: () => 8,
      },
      margin: [0, 2, 0, 10],
    };
  }

  #picture({ src = "", alt = "" }: Span, room: number): Node {
    const its = this.layout.picture(src);
    if (typeof its === "string") {
      this.layout.left(`the picture ${src.startsWith("data:") ? "in the text" : src} (${its})`);
      return {
        text: alt ? this.#text({ _type: "span", text: `[${alt}]` }, new Map()) : " ",
        color: GRAY,
        margin: [0, 0, 0, 7],
      };
    }
    const scale = Math.min(PIXEL, room / its.width, (this.high - 20) / its.height);
    return {
      image: its.name,
      width: its.width * scale,
      height: its.height * scale,
      margin: [0, 3, 0, 9],
    };
  }

  #table(block: ContentBlock, room: number): Node {
    const rows = listOf<{ cells?: unknown }>(block.rows).map((r) =>
      listOf<{ value?: unknown }>(r.cells).map((c) => listOf<ContentBlock>(c.value)),
    );
    const columns = Math.max(1, ...rows.map((r) => r.length));
    const heads = Math.min(Number(block.headerRows) || 0, rows.length);
    const sides = listOf<string | null>(block.alignment);
    const padding = columns > 8 ? 3 : 6;
    const fontSize = columns > 12 ? 6 : columns > 8 ? 7.5 : columns > 5 ? 8.5 : 9.5;
    const size = this.#size;
    this.#size = fontSize;
    const widths = shared(
      Array.from({ length: columns }, (_, c) => longest(rows.map((r) => r[c] ?? []))),
      room - columns * 2 * padding - 1,
      fontSize,
    );
    const node = {
      table: {
        widths,
        headerRows: heads,
        ...(heads && rows.length > heads ? { keepWithHeaderRows: 1 } : {}),
        body: rows.map((row, r) =>
          Array.from({ length: columns }, (_, c) => ({
            stack: (row[c] ?? []).flatMap((its) =>
              its._type === "image"
                ? [this.#picture(its as unknown as Span, widths[c] as number)]
                : this.#block(its, widths[c] as number).map(tight),
            ),
            fontSize,
            ...(r < heads ? { bold: true, fillColor: PAPER } : {}),
            ...(sides[c] === "center" || sides[c] === "right" ? { alignment: sides[c] } : {}),
          })),
        ),
      },
      layout: {
        hLineWidth: () => 0.5,
        vLineWidth: () => 0.5,
        hLineColor: () => LINE,
        vLineColor: () => LINE,
        paddingLeft: () => padding,
        paddingRight: () => padding,
        paddingTop: () => 3.5,
        paddingBottom: () => 2.5,
      },
      margin: [0, 3, 0, 11],
    };
    this.#size = size;
    return node;
  }
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: "\u00a0" };
/** The words a piece of HTML shows. */
const shownOf = (html: string) =>
  html
    .replace(/<!--[\s\S]*?(-->|$)/g, "")
    .replace(/<(script|style)\b[\s\S]*?(<\/\1>|$)/gi, "")
    .replace(/<[^<>]*>/g, " ")
    .replace(/&(\w+);/g, (all, name) => ENTITIES[name] ?? all)
    .replace(/\s+/g, " ")
    .trim();

const tight = (node: Node): Node => (node.image ? node : { ...node, margin: [0, 0, 0, 0] });

/** What stands beside a line on its left. */
const beside = (stack: Node[], color: string, look: Node): Node => ({
  table: { widths: ["*"], body: [[{ stack, ...look }]] },
  layout: {
    hLineWidth: () => 0,
    vLineWidth: (i: number) => (i ? 0 : 2.5),
    vLineColor: () => color,
    paddingLeft: () => 12,
    paddingRight: () => 0,
    paddingTop: () => 2,
    paddingBottom: () => 0,
  },
  margin: [0, 2, 0, 8],
});

/** The box of a task, with its hook. */
const box = (done: boolean): Node => ({
  canvas: [
    { type: "rect", x: 5, y: 3, w: 8, h: 8, r: 1.5, lineWidth: 0.7, lineColor: "#555" },
    ...(done
      ? [
          {
            type: "polyline",
            lineWidth: 1.1,
            lineColor: "#222",
            points: [
              { x: 6.7, y: 7.2 },
              { x: 8.5, y: 9 },
              { x: 11.5, y: 5 },
            ],
          },
        ]
      : []),
  ],
});

/** Of a column: the letters of its longest cell, and of its longest word. */
function longest(cells: readonly ContentBlock[][]) {
  const its = { all: 1, word: 1 };
  for (const cell of cells)
    for (const block of cell) {
      const words = block._type === "image" ? "picture picture" : wordsOf(block);
      its.all = Math.max(its.all, words.length);
      for (const word of words.split(/\s+/)) its.word = Math.max(its.word, word.length);
    }
  return its;
}
/** The widths of a table's columns: each as wide as it needs, or the room shared by what they hold,
 * none so narrow that its words are cut when there is room for them. */
function shared(columns: { all: number; word: number }[], room: number, size: number): number[] {
  const letter = size * 0.56;
  const whole = columns.map(({ all }) => all * letter + 4);
  const sum = (its: number[]) => its.reduce((a, b) => a + b, 0);
  if (sum(whole) <= room) return whole;
  let least = columns.map(({ word }) => Math.min(word * letter + 4, room / 2));
  if (sum(least) > room) least = least.map((w) => (w * room) / sum(least));
  const rest = room - sum(least);
  // a cell of many lines needs less than one of few
  const wants = whole.map((w, i) => Math.sqrt(Math.max(0, w - (least[i] as number))));
  const all = sum(wants) || 1;
  return least.map((w, i) => w + (rest * (wants[i] as number)) / all);
}
