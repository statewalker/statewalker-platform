// How a link in one file of a project names another: relative to it ("../Lamp%20room.md#part"), or
// from the top of the project ("/Rooms/Lamp%20room.md"), as GitHub reads both.
//
// Paths are a project's own ("Rooms/Lamp room.md"), as its files are named; addresses are written
// as a link needs them.

import { plainUri } from "@statewalker/core.sdk";

const folderOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);
/** `path` as an address: each name escaped, parentheses too, which would end a link. */
export const addressOf = (path: string) =>
  path
    .split("/")
    .map((name) => encodeURIComponent(name).replace(/[()]/g, (c) => (c === "(" ? "%28" : "%29")))
    .join("/");

/** An address cut in two: what comes before its `?` or `#`, and the rest. */
export function splitHref(href: string): [address: string, rest: string] {
  const at = href.search(/[?#]/);
  return at < 0 ? [href, ""] : [href.slice(0, at), href.slice(at)];
}

/** The section a link names after its `#` ("plan.md#the-budget"), by its key. */
export function sectionIn(href: string): string | undefined {
  const at = href.indexOf("#");
  const key = at < 0 ? "" : href.slice(at + 1);
  try {
    return decodeURIComponent(key) || undefined;
  } catch {
    return key;
  }
}

/** Where a link leads in a file: a section, or lines of it as "#L4-L9" names them. */
export function placeAt(
  section: string,
): { section: string } | { startLine: number; endLine?: number } {
  const [, from, to] = /^L(\d+)(?:-L?(\d+))?$/.exec(section) ?? [];
  if (!from) return { section };
  return { startLine: Number(from), ...(to && { endLine: Number(to) }) };
}

/** The path an address in the file `from` leads to, in the project whose address is `root`
 * ("resource://notes"); undefined when it leaves the project (the web),
 * or stays in the file (`#part`). */
export function pathOf(href: string, from: string, root: string): string | undefined {
  let [address] = splitHref(href);
  const own = `${root}/`;
  if (address.startsWith(own)) address = address.slice(own.length - 1);
  if (!address || /^[a-z][a-z0-9+.-]*:/i.test(address) || address.startsWith("//")) return;
  const parts = address.startsWith("/") ? [] : folderOf(from).split("/").slice(0, -1);
  for (const part of address.split("/")) {
    if (part === "..") {
      if (!parts.length) return;
      parts.pop();
    } else if (part && part !== ".") parts.push(plainUri(part));
  }
  return parts.join("/") || undefined;
}

/** `to` as the file `from` names it: relative to it, or from the top of the project. */
export function hrefTo(to: string, from: string, fromTop = false): string {
  if (fromTop) return `/${addressOf(to)}`;
  const here = folderOf(from).split("/").slice(0, -1);
  const there = to.split("/");
  let same = 0;
  while (same < here.length && same < there.length - 1 && here[same] === there[same]) same++;
  return [...here.slice(same).map(() => ".."), ...there.slice(same).map(addressOf)].join("/");
}

export const isNote = (path: string) => /\.(md|markdown)$/i.test(path);
/** A note's name, as `[[…]]` and people give it. */
export const nameOfNote = (path: string) =>
  path.slice(path.lastIndexOf("/") + 1).replace(/\.(md|markdown)$/i, "");

export const isPicture = (path: string) => /\.(png|jpe?g|gif|svg|webp|avif|bmp)$/i.test(path);

/** How many files or headings are offered for what is typed. */
export const SHOWN = 8;

/** The ids GitHub gives a note's headings, in their order. */
export function slugsOf(labels: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return labels.map((label) => {
    const slug = label
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "")
      .replace(/ /g, "-");
    const n = seen.get(slug) ?? 0;
    seen.set(slug, n + 1);
    return n ? `${slug}-${n}` : slug;
  });
}

/** How well `text` answers `words`: 0 when one of them is not in it. */
function score(words: readonly string[], name: string, path: string): number {
  let sum = 1;
  for (const word of words) {
    const at = name.indexOf(word);
    if (at === 0) sum += 4;
    else if (at > 0) sum += /[\p{L}\p{N}]/u.test(name[at - 1] ?? "") ? 2 : 3;
    else if (path.includes(word)) sum += 1;
    else return 0;
  }
  return sum;
}

/** The best of `items` for what was typed; among equals notes first, then short names. */
export function best<T extends { label: string; detail?: string; note?: boolean }>(
  query: string,
  items: readonly T[],
): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return items
    .map((item) => {
      const name = item.label.toLowerCase();
      return { item, score: score(words, name, `${item.detail ?? ""}/${name}`.toLowerCase()) };
    })
    .filter((x) => x.score)
    .sort(
      (a, b) =>
        b.score - a.score ||
        Number(!!b.item.note) - Number(!!a.item.note) ||
        a.item.label.length - b.item.label.length,
    )
    .slice(0, SHOWN)
    .map((x) => x.item);
}

/** The longest title of a section, and the longest key made of one. */
export const MAX_TITLE = 300;

/** Gives a document's headings, in its order, the keys of its sections (`DocumentSection`): the
 * words, lower case, joined by hyphens, numbered when they come again. */
export function sectionKeys(): (title: string) => string {
  const used = new Set<string>();
  const last = new Map<string, number>();
  return (title) => {
    const base =
      title
        .slice(0, MAX_TITLE)
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s-]/gu, "")
        .trim()
        .replace(/[\s-]+/g, "-") || "section";
    let n = (last.get(base) ?? 0) + 1;
    while (used.has(n === 1 ? base : `${base}-${n}`)) n++;
    last.set(base, n);
    const key = n === 1 ? base : `${base}-${n}`;
    used.add(key);
    return key;
  };
}

/** Which of a document's headings starts the section `key`; -1 when none does. */
export function headingAt(key: string, titles: readonly string[]): number {
  const keyOf = sectionKeys();
  return titles.findIndex((title) => keyOf(title) === key);
}

/** A line of Markdown in the words its page shows: no marks of a heading, a bullet or a quote, links and
 * pictures by their texts, nothing around what is bold or code. For lists of places in notes. */
export const plainLine = (line: string): string =>
  line
    .replace(/^\s*(?:(?:>|#{1,6}|[-*+])\s+)*(\d+[.)]\s+)?(?:\[[ xX]\]\s+)?/, "$1")
    .replace(/!?\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/g, (_, to, as) => as || to)
    // one cut at its end has no bracket that closes it
    .replace(/!?\[([^\]]*)\]\((?:<[^>]*>|[^()\s<]|\([^()]*\)|\s+["'][^"']*["'])*(?:\)|…?$)/g, "$1")
    .replace(/(`+)(.+?)\1/g, "$2")
    .replace(/(\*\*|__|~~)(?=\S)(.+?)\1/g, "$2")
    .replace(/(^|[^\p{L}\p{N}*_])([*_])(?=\S)([^*_]+?)\2(?![\p{L}\p{N}])/gu, "$1$3");
