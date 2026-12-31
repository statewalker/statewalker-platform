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
