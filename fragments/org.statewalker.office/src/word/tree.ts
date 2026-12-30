// The elements of a part of a Word document, by their places in its text: a change is made in the
// text itself, so all it does not name stays as it is, byte for byte. No DOM, on every host, within
// bounds: a file may be made to harm its reader.

import { TooLarge } from "@statewalker/fragment.compare/archive";
import { attribute } from "@statewalker/fragment.compare/xml";
import { Unreadable } from "@statewalker/system.files/content";

export interface El {
  /** With its prefix: `w:p`. */
  name: string;
  /** Where its first tag begins and ends, its last tag begins, and it ends. The two tags are one
   * in an empty element. */
  at: number;
  inner: number;
  close: number;
  end: number;
  parent: El | undefined;
  kids: El[];
}

/** What is put in the place of a piece of a text. */
export interface Splice {
  from: number;
  to: number;
  text: string;
}

/** The most elements of one part, and one inside another. */
const MAX_ELEMENTS = 1_000_000;
const MAX_DEPTH = 256;

const damaged = () => new Unreadable("damaged");

/** The end of a tag that begins at `at`: a `>` in quotes ends none. */
function endOf(xml: string, at: number): number {
  let end = xml.indexOf(">", at);
  // most tags hold none
  while (end >= 0) {
    const tag = xml.slice(at, end).replace(/"[^"]*"|'[^']*'/g, "");
    if (!/["']/.test(tag)) return end;
    end = xml.indexOf(">", end + 1);
    if (end - at > 1_000_000) break;
  }
  throw damaged();
}

/** The root element of `xml`. */
export function treeOf(xml: string, tick: () => void): El {
  const top: El = { name: "", at: 0, inner: 0, close: 0, end: 0, parent: undefined, kids: [] };
  let open = top;
  let depth = 0;
  let count = 0;
  for (let at = xml.indexOf("<"); at >= 0; ) {
    if (count++ % 256 === 0) tick();
    if (count > MAX_ELEMENTS * 2) throw new TooLarge();
    const next = xml[at + 1];
    if (next === "?" || xml.startsWith("<!--", at)) {
      const mark = next === "?" ? "?>" : "-->";
      const end = xml.indexOf(mark, at);
      if (end < 0) throw damaged();
      at = xml.indexOf("<", end + mark.length);
      continue;
    }
    // no Office program writes a document type or a CDATA section
    if (next === "!") throw damaged();
    const end = endOf(xml, at) + 1;
    if (next === "/") {
      if (!open.parent || xml.slice(at + 2, end - 1).trim() !== open.name) throw damaged();
      open.close = at;
      open.end = end;
      open = open.parent;
      depth--;
    } else {
      const name = /^[^\s/>]+/.exec(xml.slice(at + 1, Math.min(end, at + 200)))?.[0];
      if (!name) throw damaged();
      const el: El = { name, at, inner: end, close: end, end, parent: open, kids: [] };
      open.kids.push(el);
      if (xml[end - 2] !== "/") {
        open = el;
        if (++depth > MAX_DEPTH) throw new TooLarge();
      }
    }
    at = xml.indexOf("<", end);
  }
  const root = top.kids[0];
  if (open !== top || !root || top.kids.length > 1) throw damaged();
  root.parent = undefined;
  return root;
}

/** All between the `<` and the `>` of an element's first tag. */
export const tagOf = (xml: string, el: El) => xml.slice(el.at + 1, el.inner - 1);
export const attr = (xml: string, el: El, name: string) => attribute(tagOf(xml, el), name);
export const source = (xml: string, el: El) => xml.slice(el.at, el.end);
export const kid = (el: El | undefined, name: string) => el?.kids.find((k) => k.name === name);

/** An element and all it holds, in order; what `skip` says is passed over with all it holds. */
export function* within(el: El, skip?: (el: El) => boolean): Generator<El> {
  yield el;
  for (const k of el.kids) if (!skip?.(k)) yield* within(k, skip);
}

/** What `el` is in, the nearest first. */
export function* above(el: El): Generator<El> {
  for (let at = el.parent; at; at = at.parent) yield at;
}

/** `xml` with the splices made. Those at one place are in their order there. */
export function spliced(xml: string, splices: readonly Splice[]): string {
  const sorted = splices
    .map((s, i) => ({ ...s, i }))
    .sort((a, b) => a.from - b.from || a.to - b.to || a.i - b.i);
  let made = "";
  let at = 0;
  for (const { from, to, text } of sorted) {
    if (from < at) throw new Error("Two changes of one place");
    made += xml.slice(at, from) + text;
    at = to;
  }
  return made + xml.slice(at);
}

/** Where the place `at` of the old text is in the new one. */
export function moved(at: number, splices: readonly Splice[]): number {
  let by = 0;
  // what is put in at the place itself is before it
  for (const { from, to, text } of splices) if (to <= at) by += text.length - (to - from);
  return at + by;
}

// what XML cannot hold
// biome-ignore lint/suspicious/noControlCharactersInRegex: these are what is looked for
const NO_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g;
export const escaped = (text: string) =>
  text
    .replace(NO_XML, "")
    .replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
