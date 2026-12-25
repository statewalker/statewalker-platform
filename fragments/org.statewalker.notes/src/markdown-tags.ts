// The tags of a Markdown text: `#roof/slate` among its words, and `tags:` in the properties at its
// top. Read line by line, in the time the text's length asks for.

import { lineLinks, propertiesEnd, proseLines, type WrittenLink } from "./markdown-links.js";

/** A tag as written, without its `#`; `line` counts from 0, and `at` is its place in that line. */
export interface WrittenTag {
  tag: string;
  line: number;
  at: number;
  /** The line. */
  text: string;
}

/** The longest tag, in letters. */
const MAX_TAG = 100;
/** Letters, digits, `_`, `-`, and `/` between a tag and a narrower one. */
const TAG = /(?<![^\s([{"'*>,;])#([\p{L}\p{M}\p{N}_/-]+)/gu;
const CODE = /`+[^`]*`+/g;

/** `written` as a tag; undefined for what is none, a number for one. */
function tagOf(written: string): string | undefined {
  const whole = written
    .split("/")
    .filter((part) => part)
    .join("/");
  let end = whole.length;
  while (whole[end - 1] === "-") end--;
  const tag = whole.slice(0, end);
  return tag && tag.length <= MAX_TAG && /[^\p{N}/-]/u.test(tag) ? tag : undefined;
}

export function* tagsIn(text: string): Generator<WrittenTag> {
  yield* propertyTags(text);
  let number = 0;
  let counted = 0;
  for (const { line, at } of proseLines(text)) {
    if (!line.includes("#")) continue;
    for (let i = text.indexOf("\n", counted); i >= 0 && i < at; i = text.indexOf("\n", i + 1)) {
      number++;
      counted = i + 1;
    }
    const plain = line.replace(CODE, (code) => " ".repeat(code.length));
    const links: WrittenLink[] = [];
    lineLinks(line, 0, links);
    links.sort((a, b) => a.start - b.start);
    // where the links that began before a tag end, at most
    let next = 0;
    let linked = 0;
    for (const found of plain.matchAll(TAG)) {
      const tag = tagOf(found[1] ?? "");
      for (let l = links[next]; l && l.start <= found.index; l = links[++next])
        linked = Math.max(linked, l.end);
      if (tag && found.index >= linked) yield { tag, line: number, at: found.index, text: line };
    }
  }
}

/** `tags: [a, b]`, `tags: a, b`, or a list below `tags:`. */
function* propertyTags(text: string): Generator<WrittenTag> {
  const end = propertiesEnd(text);
  if (!end) return;
  const lines = text.slice(0, end).split("\n");
  const first = lines.findIndex((line) => /^tags?[ \t]*:/i.test(line));
  if (first < 0) return;
  const head = lines[first] ?? "";
  const from = head.indexOf(":") + 1;
  yield* listed(head, first, from);
  for (let i = first + 1; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const item = /^[ \t]*-[ \t]+/.exec(line);
    if (item) yield* listed(line, i, item[0].length);
    else if (line.trim()) return;
  }
}

function* listed(text: string, line: number, from: number): Generator<WrittenTag> {
  for (const found of text.slice(from).matchAll(/[^\s,[\]"'#]+/g)) {
    const tag = tagOf(found[0]);
    if (tag && /^[\p{L}\p{M}\p{N}_/-]+$/u.test(found[0]))
      yield { tag, line, at: from + found.index, text };
  }
}
