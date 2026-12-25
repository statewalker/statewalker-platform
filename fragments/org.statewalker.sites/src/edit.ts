// Edits of a contents page's text, one at a time: a topic renamed, described, added, removed or
// moved, and the page's sources. Only the lines an edit is about change; what a person wrote
// around the tree stays. A topic is named by its line and what the line says, so an edit made on
// an older text finds its topic again, or is refused.

import {
  fileFor,
  itemOf,
  MAX_TOPICS,
  type OnChange,
  oneLine,
  pageFile,
  parseContents,
  titleOf,
} from "./contents.js";
import { hashOf } from "./words.js";

/** A line of the tree. */
export interface Item {
  id: string;
  /** Its line, from 0, and the line after the last one of what is under it. */
  line: number;
  end: number;
  indent: number;
  /** The item it is under. */
  parent?: string;
  title: string;
  description: string;
  /** What it links: a page of its own; a section without. */
  href?: string;
}

export type Move = "up" | "down" | "in" | "out";
export type Edit =
  | { do: "title"; at: string; title: string }
  | { do: "describe"; at: string; description: string }
  /** After `at` and what is under it, or as the last one under it; the end of the tree without. */
  | { do: "add"; at?: string; under?: boolean; title: string; page: boolean }
  | { do: "remove"; at: string }
  | { do: "move"; at: string; to: Move }
  | { do: "sources"; sources: string[] }
  | { do: "when"; change: OnChange };

/** Why an edit is not made: its topic changed or went; no title; nowhere further that way; a
 * section would stand under no page; too many topics; no sources. */
export type Refusal = "changed" | "title" | "edge" | "section" | "many" | "sources";
export type Edited = { text: string; at?: string } | { refused: Refusal };

const ITEM = /^(\s*)([-*+])\s+(\S.*)$/;
const indentOf = (line: string) => (/^\s*/.exec(line)?.[0] ?? "").replaceAll("\t", "    ").length;

/** Where the properties end: the first line after them, 0 without any. */
function bodyOf(lines: readonly string[]): number {
  if (lines[0]?.trim() !== "---") return 0;
  return lines.findIndex((line, i) => i > 0 && line.trim() === "---") + 1;
}

/** The tree's lines, in order. */
export function itemsOf(text: string): Item[] {
  const lines = text.split(/\r?\n/);
  const seen = new Map<string, number>();
  const out: Item[] = [];
  const above: Item[] = [];
  for (let i = bodyOf(lines); i < lines.length; i++) {
    const line = lines[i] as string;
    const m = ITEM.exec(line);
    if (!m) continue;
    const { title, href, description = "" } = itemOf((m[3] as string).trim());
    if (!title) continue;
    const indent = indentOf(line);
    while (above.length && (above.at(-1)?.indent ?? 0) >= indent) above.pop();
    // equal lines are told apart by their order
    const said = hashOf(line.trim());
    const n = seen.get(said) ?? 0;
    seen.set(said, n + 1);
    const item: Item = {
      id: `${said}.${n}`,
      line: i,
      end: endOf(lines, i, indent),
      indent,
      title,
      description,
      ...(above.length && { parent: above.at(-1)?.id }),
      ...(href !== undefined && { href }),
    };
    out.push(item);
    above.push(item);
  }
  return out;
}

/** The line after an item's last one: its own text goes on, and the items under it. */
function endOf(lines: readonly string[], at: number, indent: number): number {
  let end = at + 1;
  for (let i = at + 1; i < lines.length; i++) {
    const line = lines[i] as string;
    if (!line.trim()) continue;
    // a paragraph goes on without an indent when no empty line stands before it
    const goesOn = !ITEM.test(line) && !/^\s*(#|```|---)/.test(line) && end === i;
    if (indentOf(line) <= indent && !goesOn) break;
    end = i + 1;
  }
  return end;
}

const lineOf = (
  indent: number,
  { title, href, description }: { title: string; href?: string; description?: string },
  mark = "-",
) =>
  `${" ".repeat(indent)}${mark} ${href === undefined ? titleOf(title) : `[${titleOf(title)}](${href})`}${
    description?.trim() ? `: ${oneLine(description)}` : ""
  }`;

/** The text with one edit made; `taken`: the names of files a new page must not take. */
export function edit(text: string, e: Edit, taken: Iterable<string> = []): Edited {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  if (e.do === "sources" || e.do === "when") return properties(lines, eol, e);
  const items = itemsOf(text);
  const item = e.at === undefined ? undefined : items.find((x) => x.id === e.at);
  if (e.at !== undefined && !item) return { refused: "changed" };
  /** The text again, and the topic that now stands at `line`. */
  const done = (line?: number): Edited => {
    const next = lines.join(eol);
    const at = line === undefined ? undefined : itemsOf(next).find((x) => x.line === line)?.id;
    return { text: next, ...(at && { at }) };
  };
  if (e.do === "add") {
    const title = titleOf(e.title);
    if (!title) return { refused: "title" };
    if (items.length >= MAX_TOPICS) return { refused: "many" };
    if (!e.page && !(e.under ? item : item?.parent)) return { refused: "section" };
    const names = new Set([...taken].map((name) => name.toLowerCase()));
    for (const { href } of items) {
      const file = href === undefined ? undefined : pageFile(href);
      if (file) names.add(file.toLowerCase());
    }
    const last = items.filter((x) => x.parent === undefined).at(-1);
    const after = item ?? last;
    const child = item && items.find((x) => x.parent === item.id);
    const indent = e.under && item ? (child?.indent ?? item.indent + 2) : (after?.indent ?? 0);
    let line = after?.end ?? lines.length;
    if (!after) {
      while (line > bodyOf(lines) && !lines[line - 1]?.trim()) line--;
      lines.length = line;
      lines.push("", "");
      line++;
    }
    const href = e.page ? encodeURI(fileFor(title, names)) : undefined;
    lines.splice(line, 0, lineOf(indent, { title, href }));
    return done(line);
  }
  if (!item) return { refused: "changed" };
  const mark = ITEM.exec(lines[item.line] as string)?.[2];
  if (e.do === "title" || e.do === "describe") {
    const next = e.do === "title" ? { ...item, title: e.title } : { ...item, ...e };
    if (!titleOf(next.title)) return { refused: "title" };
    lines[item.line] = lineOf(item.indent, next, mark);
    return done(item.line);
  }
  if (e.do === "remove") {
    lines.splice(item.line, item.end - item.line);
    return done();
  }
  return move(lines, items, item, e.to, done);
}

function move(
  lines: string[],
  items: readonly Item[],
  item: Item,
  to: Move,
  done: (line: number) => Edited,
): Edited {
  const beside = items.filter((x) => x.parent === item.parent);
  const i = beside.indexOf(item);
  const above = beside[i - 1];
  const parent = items.find((x) => x.id === item.parent);
  const block = lines.slice(item.line, item.end);
  if (to === "up" || to === "down") {
    const other = beside[i + (to === "up" ? -1 : 1)];
    if (!other) return { refused: "edge" };
    const [first, second] = to === "up" ? [other, item] : [item, other];
    // what stands between the two, an empty line say, stays between them
    const between = lines.slice(first.end, second.line);
    const upper = lines.slice(first.line, first.end);
    const lower = lines.slice(second.line, second.end);
    lines.splice(first.line, second.end - first.line, ...lower, ...between, ...upper);
    return done(to === "up" ? first.line : first.line + lower.length + between.length);
  }
  const under = to === "in" ? above : parent;
  if (!under) return { refused: "edge" };
  if (to === "out" && item.href === undefined && under.parent === undefined)
    return { refused: "section" };
  const child = items.find((x) => x.parent === under.id);
  const indent = to === "in" ? (child?.indent ?? under.indent + 2) : under.indent;
  const moved = block.map((line) =>
    line.trim()
      ? " ".repeat(Math.max(0, indentOf(line) + indent - item.indent)) + line.trimStart()
      : line,
  );
  lines.splice(item.line, block.length);
  const line = to === "in" ? under.end : under.end - block.length;
  lines.splice(line, 0, ...moved);
  return done(line);
}

/** One of the page's properties written again; the others, and their order, stay. */
function properties(
  lines: string[],
  eol: string,
  e: Extract<Edit, { do: "sources" | "when" }>,
): Edited {
  const [name, written] =
    e.do === "sources"
      ? ([
          "sources",
          e.sources
            .map(oneLine)
            .filter(Boolean)
            .map((s) => `  - ${JSON.stringify(s)}`),
        ] as const)
      : (["when-files-change", []] as const);
  if (e.do === "sources" && !written.length) return { refused: "sources" };
  const head = e.do === "when" ? `${name}: ${e.change}` : `${name}:`;
  let end = bodyOf(lines);
  if (!end) {
    lines.unshift("---", "---");
    end = 2;
  }
  const at = lines.findIndex((line, i) => i > 0 && i < end - 1 && line.startsWith(`${name}:`));
  if (at < 0) lines.splice(end - 1, 0, head, ...written);
  else {
    let last = at + 1;
    while (last < end - 1 && /^\s*(-\s|#|$)|^\s+\S/.test(lines[last] as string)) last++;
    lines.splice(at, last - at, head, ...written);
  }
  return { text: lines.join(eol) };
}

/** The topics as rows a page draws: each with how deep it stands, and what it is. */
export function rowsOf(text: string) {
  const { problems } = parseContents(text);
  const depths = new Map<string, number>();
  return itemsOf(text).map((x) => {
    const depth = x.parent === undefined ? 0 : (depths.get(x.parent) ?? 0) + 1;
    depths.set(x.id, depth);
    const file = x.href === undefined ? undefined : pageFile(x.href);
    const problem = problems.find((p) => p.line === x.line + 1)?.problem;
    return { ...x, depth, ...(file && { file }), ...(problem && { problem }) };
  });
}
