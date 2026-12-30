// A Word document's content: its paragraphs with their headings, lists, bold, italic and links, its
// tables, then its footnotes. Deleted text of tracked changes and a drawing's older copy are left
// out, as are headers, footers and comments.

import { attribute, decode, links as linksOf, tagsOf } from "@statewalker/fragment.compare/xml";
import type { ContentDocument } from "@statewalker/system.files/api";
import {
  byHeadings,
  type Item,
  linkOf,
  marked,
  type Paragraph,
  Paragraphs,
  type Source,
  Tables,
} from "./model.js";

/** A toggle property (`<w:b/>`, `<w:b w:val="0"/>`). */
const on = (tag: string) => !/^(0|false|off|none)$/.test(attribute(tag, "w:val") ?? "");

/** The part that holds the text. */
export const BODY = "word/document.xml";

/** What a paragraph style says: its heading level, or its list and the level in it. */
export interface Style {
  heading?: number;
  list?: string;
  level?: number;
}

/** The paragraph styles, by id. */
export function stylesOf({ archive }: Source): Map<string, Style> {
  const styles = new Map<string, Style & { based?: string }>();
  let id: string | undefined;
  for (const { name, tag, opens, closes } of tagsOf(archive, "word/styles.xml")) {
    if (name === "w:style") {
      id = closes ? undefined : attribute(tag, "w:styleId");
      if (id !== undefined) styles.set(id, {});
      continue;
    }
    const style = id === undefined ? undefined : styles.get(id);
    if (!style || !opens) continue;
    const value = attribute(tag, "w:val") ?? "";
    if (name === "w:name") {
      const level = /^heading ([1-9])$/i.exec(value)?.[1];
      if (level) style.heading = Number(level);
      else if (/^title$/i.test(value)) style.heading = 1;
    } else if (name === "w:outlineLvl") style.heading ??= Number(value) + 1;
    else if (name === "w:numId") style.list = value;
    else if (name === "w:ilvl") style.level = Number(value) + 1;
    else if (name === "w:basedOn") style.based = value;
  }
  const whole = new Map<string, Style>();
  for (const [name, style] of styles) {
    const all: Style = {};
    let at: (Style & { based?: string }) | undefined = style;
    // a style takes what it does not say from the one it is based on; a chain made endless is cut
    for (let i = 0; at && i < 10; i++) {
      all.heading ??= at.heading;
      all.list ??= at.list;
      all.level ??= at.level;
      at = at.based === undefined ? undefined : styles.get(at.based);
    }
    // level 10 is a body text's
    if (all.heading !== undefined)
      all.heading = all.heading <= 9 ? Math.min(all.heading, 6) : undefined;
    whole.set(name, all);
  }
  return whole;
}

/** Which lists are numbered, by `<list>/<level>`. */
export function numbered({ archive }: Source): Set<string> {
  const formats = new Map<string, Set<string>>();
  const found = new Set<string>();
  let abstract: Set<string> | undefined;
  let list = "";
  let level = "";
  for (const { name, tag, opens, closes } of tagsOf(archive, "word/numbering.xml")) {
    if (name === "w:abstractNum") {
      abstract = closes ? undefined : new Set();
      if (abstract) formats.set(attribute(tag, "w:abstractNumId") ?? "", abstract);
    } else if (!opens) continue;
    else if (name === "w:lvl") level = attribute(tag, "w:ilvl") ?? "0";
    else if (name === "w:numFmt" && !/^(bullet|none)$/.test(attribute(tag, "w:val") ?? ""))
      abstract?.add(level);
    else if (name === "w:num") list = attribute(tag, "w:numId") ?? "";
    else if (name === "w:abstractNumId")
      for (const l of formats.get(attribute(tag, "w:val") ?? "") ?? []) {
        // nine levels a list has at most
        if (l.length === 1) found.add(`${list}/${l}`);
        archive.tick(l.length);
      }
  }
  return found;
}

/** What is in no paragraph a reader sees. */
export const SKIP = /^(mc:Fallback|w:del|w:moveFrom)$/;

/** What a part holds, in order. */
function items(
  source: Source,
  part: string,
  styles: Map<string, Style>,
  numbers: Set<string>,
): Item[] {
  const { archive, budget } = source;
  const found: Item[] = [];
  const listed = (p: Paragraph, list: string) => {
    if (list === "0") p.list = undefined;
    else p.list = numbers.has(`${list}/${(p.level ?? 1) - 1}`) ? "number" : "bullet";
  };
  const paragraphs = new Paragraphs(budget);
  const tables = new Tables(budget);
  const links = linksOf(archive, part);
  const other = part === BODY ? {} : { part };
  let skipped = 0;
  let marks: string[] = [];
  let run = false;
  let href: string | undefined;
  for (const { name, tag, opens, closes, words, at } of tagsOf(archive, part)) {
    if (SKIP.test(name) && opens !== closes) skipped = Math.max(0, skipped + (opens ? 1 : -1));
    if (skipped) continue;
    const p = paragraphs.now;
    if (name === "w:p") {
      if (opens) Object.assign(paragraphs.start(at), other);
      if (closes) {
        const done = paragraphs.end();
        if (done && !tables.put(done)) found.push(done);
      }
    } else if (name === "w:tbl") {
      if (opens) tables.start(at);
      if (closes) {
        const table = tables.end();
        if (table) found.push(Object.assign(table, other));
      }
    } else if (name === "w:tr" && opens) tables.row();
    else if (name === "w:tc") {
      if (opens) tables.cell(at);
      if (closes) tables.endCell();
    } else if (name === "w:gridSpan" && opens) {
      tables.span(Number(attribute(tag, "w:val")) || 1);
    } else if (name === "w:r") {
      run = !closes;
      marks = [];
    } else if (name === "w:hyperlink")
      href = closes ? undefined : linkOf(links.get(attribute(tag, "r:id") ?? ""));
    else if (!opens || !p) continue;
    else if (name === "w:t") paragraphs.add(decode(words), marks, href);
    else if (name === "w:tab" && run) paragraphs.add("\t", marks, href);
    else if (name === "w:noBreakHyphen" && run) paragraphs.add("\u2011", marks, href);
    else if ((name === "w:br" || name === "w:cr") && run) paragraphs.add("\n", marks, href);
    else if (run && name === "w:b" && on(tag)) marks = marked(marks, "strong");
    else if (run && name === "w:i" && on(tag)) marks = marked(marks, "em");
    else if (run && name === "w:strike" && on(tag)) marks = marked(marks, "strike-through");
    else if (run) continue;
    else if (name === "w:pStyle") {
      const style = styles.get(attribute(tag, "w:val") ?? "");
      p.heading = style?.heading;
      p.level = style?.level;
      if (style?.list) listed(p, style.list);
    } else if (name === "w:outlineLvl") {
      const level = Number(attribute(tag, "w:val"));
      if (level >= 0 && level < 9) p.heading ??= Math.min(level + 1, 6);
    } else if (name === "w:ilvl")
      p.level = Math.min(Math.max(Number(attribute(tag, "w:val")) || 0, 0), 8) + 1;
    else if (name === "w:numId") listed(p, attribute(tag, "w:val") ?? "0");
  }
  // a heading's number is no list
  for (const item of found) if ("spans" in item && item.heading) item.list = undefined;
  return found;
}

/** The document's paragraphs and tables, its notes last. */
export function wordItems(source: Source): Item[] {
  const styles = stylesOf(source);
  const numbers = numbered(source);
  const all = items(source, BODY, styles, numbers);
  for (const [part, title] of [
    ["word/footnotes.xml", "Footnotes"],
    ["word/endnotes.xml", "Endnotes"],
  ] as const) {
    if (!source.archive.names.includes(part)) continue;
    const notes = items(source, part, new Map(), numbers);
    if (notes.length) all.push({ spans: [{ text: title }], heading: 1 }, ...notes);
  }
  return all;
}

export const word = (source: Source): ContentDocument => byHeadings(source.name, wordItems(source));
