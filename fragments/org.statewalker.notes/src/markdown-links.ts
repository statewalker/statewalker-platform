// The links written in a Markdown text, where each address stands in it, and where it leads: what
// the index of links is made of, and what a renamed file's links are changed with. The text is read
// once from its start to its end, whatever it holds: anyone who can write a file can write a long one.
//
// Paths are a project's own ("Notes/Lamp room.md"), as its files are named; addresses are written
// as a link needs them ("Lamp%20room.md").

/** A link as written in a text. */
export interface WrittenLink {
  /** Where its address stands in the text. */
  start: number;
  end: number;
  /** The address as it is read ("../a%20b.md#part"); of `[[Name#part|words]]`, "Name#part". */
  href: string;
  /** `[[…]]`: it names a note, not an address. */
  wiki: boolean;
  /** Its address is written between `<` and `>`. */
  pointed: boolean;
}

/** The longest address read as one, in letters. */
const MAX_HREF = 2000;
/** What may follow an address in `(…)`: its end, or a title. */
const AFTER = /\)|[ \t]+["'()]/y;
const ESCAPE = /\\([!-/:-@[-`{-~])/g;

/** Where the YAML properties at the top of `text` end; 0 without any. */
function propertiesEnd(text: string): number {
  if (!/^---[ \t]*\r?\n/.test(text)) return 0;
  const close = /\n---[ \t]*(?:\r?\n|$)/g;
  close.lastIndex = 3;
  return close.exec(text) ? close.lastIndex : 0;
}

/** A line of a code block written with four spaces, where nothing says it is a list's. */
const INDENTED = /^(?: {4}| {0,3}\t)/;
const ITEM = /^ {0,3}(?:[-+*]|\d{1,9}[.)])(?:[ \t]|\r?$)/;
const HEADING = /^ {0,3}#{1,6}[ \t]/;
/** The start of a fenced block, on a list's or a quote's line too; and what may close one. */
const OPENS = /^(?:[ \t>]|[-+*][ \t]|\d{1,9}[.)][ \t])*(`{3,}|~{3,})(.*)/;
const CLOSES = /^[ \t>]*(`{3,}|~{3,})(.*)/;

/** Every link of `text`, in order: `[words](address)`, `[name]: address` and `[[Name]]`; those in
 * code, and in the properties at the top, are text. */
export function linksIn(text: string): WrittenLink[] {
  const links: WrittenLink[] = [];
  let at = propertiesEnd(text);
  let fence: { sign: string; length: number } | undefined;
  // whether a paragraph may start here, and what an indented line would belong to
  let free = true;
  let inList = false;
  let inCode = false;
  while (at < text.length) {
    const newline = text.indexOf("\n", at);
    const end = newline < 0 ? text.length : newline;
    const line = text.slice(at, end);
    const mark = (fence ? CLOSES : OPENS).exec(line);
    if (fence) {
      const [, signs = "", rest = ""] = mark ?? [];
      if (signs[0] === fence.sign && signs.length >= fence.length && !rest.trim())
        fence = undefined;
      free = true;
    } else if (!line.trim()) free = true;
    else if (INDENTED.test(line) && !inList && (free || inCode)) inCode = true;
    else if (mark?.[1] && !(mark[1][0] === "`" && mark[2]?.includes("`")))
      fence = { sign: mark[1][0] as string, length: mark[1].length };
    else {
      if (ITEM.test(line)) inList = true;
      else if (free && !/^[ \t]/.test(line)) inList = false;
      inCode = false;
      free = HEADING.test(line);
      lineLinks(line, at, links);
    }
    at = end + 1;
  }
  return links;
}

/** Adds the links of one line, which starts at `offset` in its text. */
function lineLinks(line: string, offset: number, links: WrittenLink[]) {
  if (!line.includes("[")) return;
  // `[^1]: text` is a footnote, and `[Ada]: hello there` a sentence: a title alone may follow
  const definition = /^ {0,3}\[(?!\^)[^\]]{1,999}\]:[ \t]*(?=\S)/.exec(line);
  if (definition) {
    const found = addressAt(line, definition[0].length);
    if (
      found.href !== undefined &&
      /^(?:[ \t]+["'(].*["')])?[ \t\r]*$/.test(line.slice(found.next))
    )
      return void links.push(linkOf(found, offset));
  }
  // where the last run of backticks of each length starts: one with none after it opens no code
  const runs = new Map<number, number>();
  for (const run of line.matchAll(/`+/g)) runs.set(run[0].length, run.index);
  const lastClose = line.lastIndexOf("]]");
  let i = 0;
  while (i < line.length) {
    const sign = line[i];
    if (sign === "\\") i += 2;
    else if (sign === "`") {
      const length = runAt(line, i);
      i += length;
      if ((runs.get(length) ?? -1) < i) continue;
      for (;;) {
        i = line.indexOf("`", i);
        const closing = runAt(line, i);
        i += closing;
        if (closing === length) break;
      }
    } else if (sign === "[" && line[i + 1] === "[" && i + 2 < lastClose) {
      const close = line.indexOf("]]", i + 2);
      const inside = line.slice(i + 2, close);
      const name = inside.split("|", 1)[0] ?? "";
      if (name.trim() && name.length <= MAX_HREF && !inside.includes("["))
        links.push({
          start: offset + i + 2,
          end: offset + i + 2 + name.length,
          href: name.trim(),
          wiki: true,
          pointed: false,
        });
      i = close + 2;
    } else if (sign === "]" && line[i + 1] === "(") {
      let from = i + 2;
      while (line[from] === " " || line[from] === "\t") from++;
      const found = addressAt(line, from);
      // a title may follow, then the link closes
      AFTER.lastIndex = found.next;
      if (found.href !== undefined && AFTER.test(line)) links.push(linkOf(found, offset));
      i = Math.max(found.next, i + 2);
    } else i++;
  }
}

function runAt(line: string, from: number): number {
  let to = from;
  while (line[to] === "`") to++;
  return to - from;
}

interface Address {
  start: number;
  end: number;
  href?: string;
  pointed: boolean;
  /** Where what follows it starts. */
  next: number;
}
const linkOf = ({ start, end, href = "", pointed }: Address, offset: number): WrittenLink => ({
  start: offset + start,
  end: offset + end,
  href,
  wiki: false,
  pointed,
});

/** The address that starts at `from` in a line; without `href`, none does. */
function addressAt(line: string, from: number): Address {
  const pointed = line[from] === "<";
  const start = pointed ? from + 1 : from;
  let depth = 0;
  let i = start;
  for (; i < line.length; i++) {
    const c = line[i] as string;
    if (c === "\\") i++;
    else if (pointed) {
      if (c === ">" || c === "<") break;
    } else if (c === " " || c === "\t" || c === "\r") break;
    else if (c === "(") depth++;
    else if (c === ")" && --depth < 0) break;
  }
  const end = Math.min(i, line.length);
  const whole = pointed ? line[end] === ">" : depth <= 0;
  const next = pointed ? end + 1 : end;
  if (!whole || end === start || end - start > MAX_HREF) return { start, end, pointed, next };
  return { start, end, pointed, next, href: line.slice(start, end).replace(ESCAPE, "$1") };
}

// ---- where a link leads ----

const folderOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);
const decoded = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};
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
    } else if (part && part !== ".") parts.push(decoded(part));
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

/** Finds the file a `[[Name]]` means among a project's: the one at that path, else the one of that
 * name, the nearest to the project's top when there are several. */
export class Names {
  #paths = new Map<string, string>();
  #names = new Map<string, string>();
  constructor(files: Iterable<string>) {
    const sorted = [...files].sort(
      (a, b) => a.split("/").length - b.split("/").length || (a < b ? -1 : a > b ? 1 : 0),
    );
    for (const path of sorted) {
      const low = path.toLowerCase();
      const name = low.slice(low.lastIndexOf("/") + 1);
      for (const [map, key] of [
        [this.#paths, low],
        [this.#names, name],
      ] as const) {
        if (!map.has(key)) map.set(key, path);
        const short = key.replace(/\.(md|markdown)$/, "");
        if (short !== key && !map.has(short)) map.set(short, path);
      }
    }
  }
  find(target: string): string | undefined {
    const name = (target.split("#", 1)[0] ?? "").trim().replace(/^\/+/, "").toLowerCase();
    return name ? (this.#paths.get(name) ?? this.#names.get(name)) : undefined;
  }
}

// ---- links that follow a file ----

export interface Relink {
  /** The project's address ("resource://notes"). */
  root: string;
  /** Where the text's file was, and is. */
  from: string;
  to: string;
  /** Where a file that was at `path` is now. */
  moved(path: string): string;
  /** Whether the mover sees that a file or a folder was at `path`: a word that only looks like an
   * address leads nowhere, and stays. */
  had(path: string): boolean;
  /** Whether the mover sees the file that was at `path`: the path of another is written nowhere. */
  sees(path: string): boolean;
  /** The mover doesn't see every file: a `[[name]]` becomes the whole path, whoever else has one of
   * that name. */
  whole: boolean;
  /** The project's files before the move, and after it. */
  before: Names;
  after: Names;
}

/** `text` with its links leading where they did before files moved: only the addresses that would
 * lead elsewhere change, each in the form it had. `left` counts those no such form can write. */
export function relink(
  text: string,
  move: Relink,
): { text: string; changed: number; left: number } {
  let out = "";
  let last = 0;
  let changed = 0;
  let left = 0;
  for (const link of linksIn(text)) {
    const href = relinked(link.href, link.wiki, move);
    if (href === null) left++;
    if (href == null) continue;
    out += text.slice(last, link.start) + href;
    last = link.end;
    changed++;
  }
  return { text: out + text.slice(last), changed, left };
}

/** What a link becomes when files moved; undefined: it stays as it is; null: it should change, and
 * can't. */
export const relinked = (href: string, wiki: boolean, move: Relink): string | null | undefined =>
  wiki ? renamed(href, move) : readdressed(href, move);

/** What is an address by its looks, whether or not a file is there: it has a folder, or ends as a
 * file does. */
const PATH =
  /\/|\.(?:md|markdown|pdf|png|jpe?g|gif|svg|webp|docx?|xlsx?|pptx?|csv|txt|html?|json)$/i;

function readdressed(href: string, move: Relink): string | undefined {
  const { root, from, to, moved, had } = move;
  const led = pathOf(href, from, root);
  if (!led || !(PATH.test(splitHref(href)[0]) || had(led))) return;
  const target = moved(led);
  if (pathOf(href, to, root) === target) return;
  const [address, rest] = splitHref(href);
  // what the address was read from may hold signs that would end it here
  const tail = rest.replace(
    /[\s()<>\\]/g,
    (c) => `%${c.charCodeAt(0).toString(16).padStart(2, "0")}`,
  );
  const slash = address.endsWith("/") ? "/" : "";
  if (/^resource:/.test(address)) return `${root}/${addressOf(target)}${slash}${tail}`;
  return hrefTo(target, to, address.startsWith("/")) + slash + tail;
}

function renamed(name: string, move: Relink): string | null | undefined {
  const { moved, before, after, sees, whole: inFull } = move;
  const led = before.find(name);
  if (!led || !sees(led)) return;
  const target = moved(led);
  // whether it still leads there may tell of a file the mover doesn't see: then it is not asked
  if (after.find(name) === target && !(inFull && target !== led)) return;
  const [address = ""] = name.split("#", 1);
  const part = name.slice(address.length);
  const whole = /\.(md|markdown)$/i.test(address.trim());
  const short = (path: string) => (whole ? path : path.replace(/\.(md|markdown)$/i, ""));
  const own = short(target.slice(target.lastIndexOf("/") + 1));
  // a name `[[…]]` can't hold, or that reads as another file's
  const held = (inFull ? [] : [own])
    .concat(short(target))
    .find((as) => !/[[\]|#\r\n]/.test(as) && after.find(as) === target);
  if (held === undefined) return null;
  return held === address.trim() ? undefined : held + part;
}
