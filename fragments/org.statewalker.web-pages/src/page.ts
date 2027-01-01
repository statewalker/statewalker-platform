// A web page's main text, as Mozilla's Readability finds it (the reader view of a browser), in
// Markdown. Loaded when a page is read, with its parsers.

import { Readability } from "@mozilla/readability";
import { blocksToMarkdown } from "@statewalker/system.files/content";
import { parseHTML } from "linkedom";
import { Budget, blocksOf, type Item, itemsOf, textOf } from "./html.js";
import { plainPage } from "./plain.js";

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

/** How long Readability may work on a page, in milliseconds: what it is given makes little work
 * (plain.ts), and it stops where that was judged wrong. */
const TIME = 3000;

/** What Readability takes for the page's main text; undefined for a page it can't tell it of. */
function articleOf(html: string): ReturnType<Readability["parse"]> | undefined {
  try {
    const { document } = parseHTML(html);
    const reader = new Readability(document as unknown as Document, { charThreshold: 200 });
    const until = performance.now() + TIME;
    // each step of its own looks at the time first
    const steps = reader as unknown as Record<string, unknown>;
    for (const name of ["log", ...Object.keys(Readability.prototype)]) {
      const step = steps[name];
      if (typeof step !== "function") continue;
      steps[name] = (...args: unknown[]) => {
        if (performance.now() > until) throw new Error("too long");
        return step.apply(reader, args);
      };
    }
    return reader.parse();
  } catch {
    // a page it does not understand is kept whole
    return undefined;
  }
}

/** What the page `html`, read at `address`, says; undefined for one that says next to nothing
 * until a browser runs its scripts. Throws `Unreadable` for one larger than a document may be. */
export function pageText(html: string, address: string): PageText | undefined {
  // read whole first: it refuses what would hold the parsers below
  const budget = new Budget();
  const all = itemsOf(html, { budget, base: address });
  if (/<script\b/i.test(html) && isEmptyShell(all)) return undefined;
  const plain = plainPage(html);
  const base = URL.parse(plain.base ?? "", address)?.href;
  const own = line(plain.title);
  let items = itemsOf(html, { budget: new Budget(), base: base ?? address, main: true });
  const article = plain.html ? articleOf(plain.html) : undefined;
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
