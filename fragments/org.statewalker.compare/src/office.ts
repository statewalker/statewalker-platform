// The text of an Office document (OOXML and OpenDocument, ZIP archives of XML), for a comparison: a
// line per paragraph, per cell of a workbook, and a heading line per sheet, slide or part beside
// the body. Read tag by tag, once over the XML, with no DOM, on every host. What a reader does not
// see is left out: deleted text of tracked changes, and the older copy of a drawing that Word
// writes for older readers.
//
// A document is untrusted: what is unpacked (archive.ts) and the text made of it are bounded, and
// no pattern looks for a closing tag that may not be there.

import { strFromU8 } from "fflate";
import { MAX_TEXT } from "./api.js";
import { type Archive, openArchive, TooLarge } from "./archive.js";

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function decode(text: string): string {
  // a character is written in ten at most (`&#x10ffff;`)
  if (text.length > MAX_TEXT * 10) throw new TooLarge();
  return text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => {
    if (name) return NAMED[name] ?? all;
    const code = hex ? Number.parseInt(hex, 16) : Number(dec);
    return code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });
}

interface Tag {
  /** The element's name with its prefix (`w:p`), and without (`p`). */
  name: string;
  local: string;
  /** All between `<` and `>`. */
  tag: string;
  opens: boolean;
  closes: boolean;
  /** The text up to the next tag, still escaped. */
  words: string;
}

/** The tags of an XML part, in order: an empty element's opens and closes. */
function* tagsOf(xml: string): Generator<Tag> {
  let at = xml.indexOf("<");
  while (at >= 0) {
    const end = xml.indexOf(">", at);
    if (end < 0) return;
    const next = xml.indexOf("<", end);
    const tag = xml.slice(at + 1, end);
    const name = /^\/?([^\s/>]*)/.exec(tag)?.[1] ?? "";
    const ending = tag.startsWith("/");
    yield {
      name,
      local: name.slice(name.indexOf(":") + 1),
      tag,
      opens: !ending,
      closes: ending || tag.endsWith("/"),
      words: xml.slice(end + 1, next < 0 ? undefined : next),
    };
    at = next;
  }
}

const attribute = (tag: string, name: string) => {
  const found = new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
  return found === undefined ? undefined : decode(found);
};

/** Lines of text, no more of them than a comparison shows. */
class Lines {
  readonly all: string[] = [];
  #size = 0;
  /** Refuses text there is no room for, before it is made. */
  room(size: number): void {
    if (this.#size + size > MAX_TEXT) throw new TooLarge();
  }
  add(lines: readonly string[]): void {
    for (const line of lines) {
      this.room(line.length + 1);
      this.#size += line.length + 1;
      this.all.push(line);
    }
  }
}

interface Reading {
  /** The elements whose text is read; all of them when absent. */
  text?: RegExp;
  /** The elements left out with all they hold. */
  skip?: RegExp;
  /** The elements that end a line. */
  line: RegExp;
}

/** The lines of text of an XML part. */
function linesOf(xml: string, { text, skip, line }: Reading): string[] {
  const lines = new Lines();
  let now = "";
  let reading = !text;
  let skipped = 0;
  for (const { name, tag, opens, closes, words } of tagsOf(xml)) {
    if (skip?.test(name) && opens !== closes) skipped = Math.max(0, skipped + (opens ? 1 : -1));
    if (skipped) continue;
    if (opens) {
      if (/^(w:tab|text:tab)$/.test(name)) now += "\t";
      else if (/^(w:br|w:cr|a:br|text:line-break)$/.test(name)) now += "\n";
      else if (name === "text:s") {
        const spaces = Math.max(0, Number(attribute(tag, "text:c") ?? 1) || 0);
        lines.room(now.length + spaces);
        now += " ".repeat(spaces);
      }
    }
    if (text?.test(name)) reading = !closes;
    if (closes && !opens && line.test(name)) {
      lines.add(now.split("\n").map((l) => l.trimEnd()));
      now = "";
    }
    if (reading) now += decode(words);
  }
  if (now.trim()) lines.add(now.split("\n").map((l) => l.trimEnd()));
  return lines.all;
}

const WORD: Reading = { text: /^w:t$/, skip: /^(mc:Fallback|w:del)$/, line: /^w:p$/ };
const DRAWING: Reading = { text: /^a:t$/, skip: /^mc:Fallback$/, line: /^a:p$/ };
const OPEN: Reading = { skip: /^text:tracked-changes$/, line: /^(text:p|text:h)$/ };

type Read = (path: string) => string;

/** The longest path of a part: a longer one names none. */
const MAX_PATH = 1000;

/** The targets of a part's relationships, by id, as paths in the archive. */
function targets(read: Read, part: string): Map<string, string> {
  const at = part.lastIndexOf("/");
  const folder = part.slice(0, at);
  const found = new Map<string, string>();
  for (const { local, tag } of tagsOf(read(`${folder}/_rels/${part.slice(at + 1)}.rels`))) {
    // a link to a page is no part, and may be no address at all
    if (local !== "Relationship" || attribute(tag, "TargetMode") === "External") continue;
    const target = attribute(tag, "Target") ?? "";
    if (target.length > MAX_PATH) continue;
    const path = [];
    for (const step of (target.startsWith("/") ? target : `${folder}/${target}`).split("/"))
      if (step === "..") path.pop();
      else if (step && step !== ".") path.push(step);
    found.set(attribute(tag, "Id") ?? "", path.join("/"));
  }
  return found;
}

function word(read: Read, names: string[]): string[] {
  const lines = new Lines();
  lines.add(linesOf(read("word/document.xml"), WORD));
  for (const name of names.filter((n) =>
    /^word\/(header|footer|footnotes|endnotes|comments)\d*\.xml$/.test(n),
  )) {
    const more = linesOf(read(name), WORD).filter((l) => l.trim());
    if (more.length) lines.add(["", `[${name.slice(5, -4)}]`, ...more]);
  }
  return lines.all;
}

const oneLine = (text: string) => text.replace(/\r?\n/g, " ");

/** The strings the cells share, by their index. A run's reading aid (`rPh`) is no text of it. */
function sharedStrings(xml: string): string[] {
  const strings: string[] = [];
  let now = "";
  let aid = false;
  for (const { local, opens, closes, words } of tagsOf(xml)) {
    if (local === "rPh") aid = !closes;
    else if (local === "si") {
      if (opens) now = "";
      if (closes) strings.push(oneLine(now));
    } else if (local === "t" && opens && !aid) now += decode(words);
  }
  return strings;
}

/** A line for each cell of a sheet that holds something. */
function cells(xml: string, shared: string[], lines: Lines): void {
  let at = "";
  let type: string | undefined;
  let value = "";
  let formula = "";
  let inline = "";
  let aid = false;
  for (const { local, tag, opens, closes, words } of tagsOf(xml)) {
    if (local === "c") {
      if (opens) {
        at = attribute(tag, "r") ?? "";
        type = attribute(tag, "t");
        value = formula = inline = "";
      }
      if (!closes) continue;
      const shown =
        type === "s" ? (shared[Number(value)] ?? "") : type === "inlineStr" ? inline : value;
      if (!shown && !formula) continue;
      lines.room(shown.length);
      lines.add([`${at}: ${oneLine(shown)}${formula ? `  (=${formula})` : ""}`]);
    } else if (local === "rPh") aid = !closes;
    else if (!opens) continue;
    else if (local === "v") value = decode(words);
    else if (local === "f") formula = decode(words);
    else if (local === "t" && !aid) inline += decode(words);
  }
}

function workbook(read: Read): string[] | undefined {
  const lines = new Lines();
  const shared = sharedStrings(read("xl/sharedStrings.xml"));
  const paths = targets(read, "xl/workbook.xml");
  let sheets = 0;
  for (const { local, opens, tag } of tagsOf(read("xl/workbook.xml"))) {
    if (local !== "sheet" || !opens) continue;
    lines.add([...(sheets++ ? [""] : []), `[${attribute(tag, "name")}]`]);
    cells(read(paths.get(attribute(tag, "r:id") ?? "") ?? ""), shared, lines);
  }
  return sheets ? lines.all : undefined;
}

function slides(read: Read): string[] {
  const lines = new Lines();
  const paths = targets(read, "ppt/presentation.xml");
  let count = 0;
  for (const { local, opens, tag } of tagsOf(read("ppt/presentation.xml"))) {
    if (local !== "sldId" || !opens) continue;
    const slide = paths.get(attribute(tag, "r:id") ?? "") ?? "";
    const notes = [...targets(read, slide).values()].find((t) => t.includes("notesSlides/"));
    lines.add([...(count++ ? [""] : []), `[${count}]`]);
    lines.add(linesOf(read(slide), DRAWING).filter((l) => l.trim()));
    const said = notes ? linesOf(read(notes), DRAWING).filter((l) => l.trim()) : [];
    if (said.length) lines.add(["[notes]", ...said]);
  }
  return lines.all;
}

/** The extensions `officeText` reads. */
export const OFFICE = /\.(doc[xm]|dot[xm]|xls[xm]|pptx|od[tsp]|ot[tp])$/i;

/** An Office document's text; undefined when the bytes are no such document, or a damaged one. */
export function officeText(bytes: Uint8Array): string | undefined {
  try {
    const archive = openArchive(bytes);
    return archive && textIn(archive)?.join("\n");
  } catch (e) {
    if (e instanceof TooLarge) throw e;
    return undefined;
  }
}

function textIn({ names, read: part }: Archive): string[] | undefined {
  const read: Read = (path) => {
    const bytes = part(path);
    return bytes ? strFromU8(bytes) : "";
  };
  const has = (name: string) => names.includes(name);
  if (has("word/document.xml")) return word(read, names);
  if (has("xl/workbook.xml")) return workbook(read);
  if (has("ppt/presentation.xml")) return slides(read);
  return has("content.xml") ? linesOf(read("content.xml"), OPEN) : undefined;
}
