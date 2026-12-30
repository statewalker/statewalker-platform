// A page's HTML made plain for Readability: only what it looks at, and only when the work it would
// make stays small. Readability and its DOM (linkedom) read a page many times over, each element
// with all it holds: a small page made for that would hold the process for minutes. Read tag by
// tag, with no DOM, so what the page costs is known before one is made.

import { Parser } from "htmlparser2";

/** What Readability looks at of an element, or what is read of its answer (html.ts). */
const ATTRIBUTES = new Set(
  "alt aria-hidden aria-modal class colspan content datatable datetime dir hidden href id itemprop lang name property rel role rowspan style summary type".split(
    " ",
  ),
);
/** The longest one, in letters; one that is longer is cut, a link left out. */
const ATTRIBUTE = 2000;

/** Holds nothing to read. */
const NEVER = new Set(
  "style template noscript svg canvas audio video object embed iframe select button textarea dialog noembed noframes plaintext picture source".split(
    " ",
  ),
);
const EMPTY = new Set("area base br col hr img input link meta param track wbr".split(" "));

/** The most work: elements and texts, and letters, each as often as it is deep in others. */
export const WORK = { nodes: 2_000_000, letters: 60_000_000 };

export interface PlainPage {
  title?: string;
  /** The address its links are relative to. */
  base?: string;
  /** Its HTML made plain; undefined when Readability would work on it for too long. */
  html?: string;
}

const escaped = (text: string) =>
  text.replace(/[&<>"]/g, (c) => `&${{ "&": "amp", "<": "lt", ">": "gt" }[c] ?? "quot"};`);

export function plainPage(html: string): PlainPage {
  const page: PlainPage = {};
  const open: { name: string; never: boolean; written: boolean }[] = [];
  let out: string[] = [];
  let title: string[] | undefined;
  let nodes = 0;
  let letters = 0;
  let cheap = true;
  const costs = (count: number, length: number) => {
    nodes += count * (open.length + 1);
    letters += length * (open.length + 1);
    if (!cheap || (nodes <= WORK.nodes && letters <= WORK.letters)) return;
    cheap = false;
    out = [];
  };
  // each piece of a text comes alone: they are one text again
  let said: string[] = [];
  const endText = () => {
    if (!said.length) return;
    const text = said
      .join("")
      .replace(/\s+/g, open.some(({ name }) => name === "pre") ? "$&" : " ");
    said = [];
    if (open.at(-1)?.name === "script") {
      costs(1, text.length);
      if (cheap) out.push(text);
      return;
    }
    // linkedom makes a text of each sign that is written out
    const own = escaped(text);
    costs(1 + (own === text ? 0 : (text.match(/[&<>"]/g)?.length ?? 0) * 2), text.length);
    if (cheap) out.push(own);
  };
  new Parser(
    {
      onopentag(name, given) {
        endText();
        const never =
          open.at(-1)?.never ||
          NEVER.has(name) ||
          (name === "script" && given.type !== "application/ld+json");
        const written = !never && /^[a-z][a-z0-9:-]{0,40}$/.test(name);
        if (written) {
          let tag = `<${name}`;
          for (const key in given) {
            const value = given[key] ?? "";
            if (!ATTRIBUTES.has(key) || (key === "href" && value.length > ATTRIBUTE)) continue;
            tag += ` ${key}="${escaped(value.replace(/\s+/g, " ").slice(0, ATTRIBUTE))}"`;
          }
          costs(1, tag.length);
          if (cheap) out.push(`${tag}>`);
          if (name === "base") page.base ??= given.href;
          else if (name === "title" && page.title === undefined) title ??= [];
        }
        open.push({ name, never, written });
      },
      ontext(text) {
        if (open.at(-1)?.never) return;
        said.push(text);
        if (open.at(-1)?.name === "title") title?.push(text);
      },
      onclosetag(name) {
        endText();
        const closed = open.pop();
        if (name === "title" && title) {
          page.title ??= title.join("");
          title = undefined;
        }
        if (cheap && closed?.written && !EMPTY.has(name)) out.push(`</${name}>`);
      },
    },
    { decodeEntities: true },
  ).end(html);
  endText();
  if (cheap) page.html = out.join("");
  return page;
}
