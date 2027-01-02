// An SVG file as its own text: where each element, its attributes and its end are. A change of the
// drawing is a change of these places alone, so that whatever the editor doesn't know of a file (a
// program's own data, comments, filters, how it is written) stays as it was, and two people's
// changes meet as texts do.

/** Places in the text: from, and up to. */
export type Span = readonly [from: number, to: number];

export interface Attribute {
  name: string;
  /** As it reads, its entities decoded. */
  value: string;
  /** `name="value"`, whole. */
  at: Span;
  /** Between its quotes. */
  inside: Span;
}

/** An element of the file. */
export interface Part {
  /** Its place among all the elements, in the order they are written. */
  n: number;
  /** Its name without a prefix. */
  name: string;
  attributes: readonly Attribute[];
  /** The whole of it. */
  at: Span;
  /** After its name and its last attribute: a new one goes there. */
  room: number;
  /** What is between its tags; undefined for `<rect/>`. */
  inside?: Span;
  parent?: Part;
  children: readonly Part[];
}

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
export const decode = (text: string): string =>
  text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => {
    const code = hex ? Number.parseInt(hex, 16) : dec ? Number(dec) : undefined;
    if (code !== undefined) return code <= 0x10ffff ? String.fromCodePoint(code) : all;
    return ENTITIES[name] ?? all;
  });
export const encode = (text: string): string =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c] ?? "&quot;");

const local = (name: string) => name.slice(name.indexOf(":") + 1);

/** What is no element: a comment, a text as it is, an instruction. */
const ASIDE: readonly [start: string, end: string][] = [
  ["<!--", "-->"],
  ["<![CDATA[", "]]>"],
  ["<?", "?>"],
];
const NAME = /[^\s/>="'<]+/y;
const ATTRIBUTE = /\s*([^\s/>="'<]+)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y;

/** After a `<!DOCTYPE …>`, its own declarations included; -1 when it has no end. */
function afterDoctype(text: string, from: number): number {
  const open = text.indexOf("[", from);
  const end = text.indexOf(">", from);
  if (open < 0 || open > end) return end < 0 ? -1 : end + 1;
  const close = text.indexOf("]", open);
  const last = close < 0 ? -1 : text.indexOf(">", close);
  return last < 0 ? -1 : last + 1;
}

/** The elements of `text`, the outermost first; undefined when it isn't a whole XML document. */
export function readParts(text: string): Part[] | undefined {
  const parts: Part[] = [];
  const open: { part: Part; written: string; from: number }[] = [];
  for (let i = text.indexOf("<"); i >= 0; i = text.indexOf("<", i)) {
    const aside = ASIDE.find(([start]) => text.startsWith(start, i));
    if (aside || text.startsWith("<!", i)) {
      const end = aside ? text.indexOf(aside[1], i + aside[0].length) : afterDoctype(text, i);
      if (end < 0) return undefined;
      i = aside ? end + aside[1].length : end;
      continue;
    }
    if (text[i + 1] === "/") {
      const end = text.indexOf(">", i);
      const last = open.pop();
      if (!last || end < 0 || text.slice(i + 2, end).trim() !== last.written) return undefined;
      last.part.at = [last.part.at[0], end + 1];
      last.part.inside = [last.from, i];
      i = end + 1;
      continue;
    }
    const start = i;
    NAME.lastIndex = i + 1;
    const written = NAME.exec(text)?.[0];
    const parent = open.at(-1)?.part;
    if (!written || (!parent && parts.length)) return undefined;
    const attributes: Attribute[] = [];
    let room = i + 1 + written.length;
    for (;;) {
      ATTRIBUTE.lastIndex = room;
      const found = ATTRIBUTE.exec(text);
      if (!found) break;
      const raw = found[2] ?? found[3] ?? "";
      const end = ATTRIBUTE.lastIndex;
      attributes.push({
        name: found[1] as string,
        value: decode(raw),
        at: [end - found[0].trimStart().length, end],
        inside: [end - 1 - raw.length, end - 1],
      });
      room = end;
    }
    const closing = /\s*(\/?)>/y;
    closing.lastIndex = room;
    const end = closing.exec(text);
    if (!end) return undefined;
    i = closing.lastIndex;
    const part: Part = {
      n: parts.length,
      name: local(written),
      attributes,
      at: [start, i],
      room,
      children: [],
      ...(parent ? { parent } : {}),
    };
    parts.push(part);
    if (parent) (parent.children as Part[]).push(part);
    if (!end[1]) open.push({ part, written, from: i });
  }
  return parts.length && !open.length ? parts : undefined;
}

export const attribute = (part: Part, name: string): string | undefined =>
  part.attributes.find((a) => a.name === name)?.value;

/** Attributes to write, by name; undefined takes one away. */
export type Changes = Readonly<Record<string, string | undefined>>;

/** What stands at a place, to be replaced. */
export interface Edit {
  at: Span;
  to: string;
}
/** The text with all `edits` made, none of which is in another. */
export function applied(text: string, edits: readonly Edit[]): string {
  let out = "";
  let from = 0;
  for (const { at, to } of [...edits].sort((a, b) => a.at[0] - b.at[0])) {
    out += text.slice(from, at[0]) + to;
    from = at[1];
  }
  return out + text.slice(from);
}

/** The text with the attributes of `part` changed. What follows it moves; it doesn't. */
export const withAttributes = (text: string, part: Part, changes: Changes): string =>
  applied(text, attributeEdits(text, part, changes));

export function attributeEdits(text: string, part: Part, changes: Changes): Edit[] {
  const edits: Edit[] = [];
  let added = "";
  for (const [name, value] of Object.entries(changes)) {
    const own = part.attributes.find((a) => a.name === name);
    if (own && value === undefined) {
      const space = /\s*$/.exec(text.slice(0, own.at[0]))?.[0].length ?? 0;
      edits.push({ at: [own.at[0] - space, own.at[1]], to: "" });
    } else if (own && value !== undefined) {
      // whatever quotes it stands in
      const to = encode(value).replaceAll("'", "&apos;");
      if (own.value !== value) edits.push({ at: own.inside, to });
    } else if (value !== undefined) added += ` ${name}="${encode(value)}"`;
  }
  if (added) edits.push({ at: [part.room, part.room], to: added });
  return edits;
}

/** A change, and where the element it is about begins in the new text. */
export interface Changed {
  text: string;
  at: number;
}

/** The spaces before `at`, the first thing on its line; undefined when it isn't. */
export const indentAt = (text: string, at: number): string | undefined =>
  /(?:^|\n)([ \t]*)$/.exec(text.slice(0, at))?.[1];

/** The text with `markup` as the last child of `into`: over what is there. */
export function withChild(text: string, into: Part, markup: string): Changed {
  const own = indentAt(text, into.at[0]);
  const last = into.children.at(-1);
  const indent = (last && indentAt(text, last.at[0])) ?? (own === undefined ? "" : `${own}  `);
  const line = own === undefined ? "" : `\n${indent}`;
  if (!into.inside) {
    // <g/> becomes <g>…</g>
    const name = /^<([^\s/>]+)/.exec(text.slice(into.at[0]))?.[1] ?? "g";
    const head = `${text.slice(0, into.room)}>${line}`;
    const foot = `${own === undefined ? "" : `\n${own}`}</${name}>`;
    return { text: head + markup + foot + text.slice(into.at[1]), at: head.length };
  }
  const after = last ? last.at[1] : into.inside[0];
  const rest = text.slice(after);
  const head = text.slice(0, after) + line;
  // an element that was empty: its end on a line of its own
  const foot = !last && own !== undefined && /^<\//.test(rest) ? `\n${own}` : "";
  return { text: head + markup + foot + rest, at: head.length };
}

/** The place of a part with the spaces before it, its line going with it. */
export const withLine = (text: string, { at }: Part): Span => {
  const indent = indentAt(text, at[0]);
  const from = indent === undefined ? at[0] : at[0] - indent.length;
  return [from > 0 && text[from - 1] === "\n" ? from - 1 : from, at[1]];
};

export function without(text: string, part: Part): string {
  const [from, to] = withLine(text, part);
  return text.slice(0, from) + text.slice(to);
}

/** The text with `part` and `other`, two children of one element, in each other's place. */
export function swapped(text: string, part: Part, other: Part): Changed {
  const [first, second] = part.at[0] < other.at[0] ? [part, other] : [other, part];
  const cut = (p: Part) => text.slice(...p.at);
  const head = text.slice(0, first.at[0]);
  const between = text.slice(first.at[1], second.at[0]);
  return {
    text: head + cut(second) + between + cut(first) + text.slice(second.at[1]),
    at: part === second ? head.length : head.length + cut(second).length + between.length,
  };
}

/** A copy of `part` right over it, without the names (`id`) that only one may have. */
export function doubled(text: string, part: Part): Changed {
  const ids: Span[] = [];
  const walk = (p: Part) => {
    for (const a of p.attributes)
      if (a.name === "id" || a.name === "xml:id")
        ids.push([text.slice(0, a.at[0]).trimEnd().length, a.at[1]]);
    p.children.forEach(walk);
  };
  walk(part);
  const [from, to] = part.at;
  const copy = ids
    .sort((a, b) => b[0] - a[0])
    .reduce((out, [a, b]) => out.slice(0, a - from) + out.slice(b - from), text.slice(from, to));
  const indent = indentAt(text, from);
  const head = text.slice(0, to) + (indent === undefined ? "" : `\n${indent}`);
  return { text: head + copy + text.slice(to), at: head.length };
}

/** The text with what is between the tags of `part` replaced by `words`. */
export function withWords(text: string, part: Part, words: string): string {
  if (!part.inside) return withChild(text, part, encode(words)).text;
  return text.slice(0, part.inside[0]) + encode(words) + text.slice(part.inside[1]);
}
