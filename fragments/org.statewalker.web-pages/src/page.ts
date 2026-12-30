// A web page's main text, as Mozilla's Readability finds it (the reader view of a browser), in
// Markdown. Loaded when a page is read, with its parsers.

import { Readability } from "@mozilla/readability";
import { blocksToMarkdown } from "@statewalker/system.files/content";
import { parseHTML } from "linkedom";
import { Budget, blocksOf, type Item, itemsOf, textOf } from "./html.js";

export interface PageText {
  title: string;
  author?: string;
  site?: string;
  published?: string;
  markdown: string;
}

/** A page with less text than this, and scripts, may be one that draws itself in a browser. */
const DRAWN = 250;
/** It is one unless it says a whole sentence of its own. */
const SENTENCE = 60;
const isEmptyShell = (items: readonly Item[]) =>
  lengthOf(items) < DRAWN &&
  !items.some((item) => {
    const said = item.kind === "paragraph" ? textOf(item) : "";
    return said.length >= SENTENCE && !/java\s?script/i.test(said);
  });
/** The most elements Readability looks at: its time grows faster than they do. */
const ELEMENTS = 60_000;
/** The part of a page's text its main text has to hold: less is a guess that failed. */
const ENOUGH = 0.2;

const lengthOf = (items: readonly Item[]) => {
  let length = 0;
  for (const item of items)
    if (item.kind === "paragraph") length += textOf(item).length;
    else if (item.kind === "code") length += item.code.length;
    else if (item.kind === "table")
      for (const cell of item.rows.flat()) for (const p of cell) length += textOf(p).length;
  return length;
};
const line = (text: unknown) =>
  typeof text === "string"
    ? text.replace(/\s+/g, " ").trim().slice(0, 300) || undefined
    : undefined;

/** The longest attribute the parsers below look at, in letters; a link may be longer. */
const ATTRIBUTE = 1000;

/** Shortens what an element says of itself: Readability and linkedom look at it with expressions
 * that take minutes over a long value made for that. The addresses of pictures are not kept. */
function shorten(element: Element): void {
  for (const { name, value } of [...element.attributes]) {
    if (/srcset$/i.test(name)) {
      element.removeAttribute(name);
      continue;
    }
    const said = value.replace(/\s+/g, " ");
    const short = name === "href" ? said : said.slice(0, ATTRIBUTE);
    if (short !== value) element.setAttribute(name, short);
  }
}

/** What the page `html`, read at `address`, says; undefined for one that says next to nothing
 * until a browser runs its scripts. Throws `Unreadable` for one larger than a document may be. */
export function pageText(html: string, address: string): PageText | undefined {
  // read whole first: it refuses what would hold the parsers below
  const budget = new Budget();
  const all = itemsOf(html, { budget, base: address });
  if (/<script\b/i.test(html) && isEmptyShell(all)) return undefined;
  const { document } = parseHTML(html);
  const base = URL.parse(document.querySelector("base")?.getAttribute("href") ?? "", address)?.href;
  const own = line(document.querySelector("title")?.textContent);
  let items = itemsOf(html, { budget: new Budget(), base: base ?? address, main: true });
  let article: ReturnType<Readability["parse"]> | undefined;
  // (linkedom's getElementsByTagName("*") of a document finds none)
  const elements = document.querySelectorAll("*");
  if (elements.length <= ELEMENTS) {
    for (const element of [...elements]) shorten(element as unknown as Element);
    try {
      article = new Readability(document as unknown as Document, { charThreshold: 200 }).parse();
    } catch {
      // a page it does not understand is kept whole
    }
  }
  if (article?.content) {
    const main = itemsOf(article.content, { budget: new Budget(), base: base ?? address });
    if (lengthOf(main) >= lengthOf(items) * ENOUGH) items = main;
  }
  const [begins] = items;
  const heads = begins?.kind === "paragraph" && begins.heading ? textOf(begins) : undefined;
  const title = line(article?.title) ?? own ?? heads ?? new URL(address).hostname;
  // its title is written once
  if (heads === title) items = items.slice(1);
  if (!items.length) return undefined;
  let n = 0;
  return {
    title,
    author: line(article?.byline),
    site: line(article?.siteName),
    published: line(article?.publishedTime),
    markdown: blocksToMarkdown(blocksOf(items, () => `${n++}`)),
  };
}
