// The text of an Office document (OOXML and OpenDocument, ZIP archives of XML), for a comparison: a
// line per paragraph, per cell of a workbook, and a heading line per sheet, slide or part beside
// the body. Read with patterns that go once over the XML, with no DOM, on every host. What a reader
// does not see is left out: deleted text of tracked changes, and the older copy of a drawing that
// Word writes for older readers.
//
// An archive is untrusted: only the parts read here are unpacked, up to LIMIT bytes in all.

import { strFromU8, unzipSync } from "fflate";

/** The most bytes unpacked from one document (a test lowers it). */
export const LIMITS = { size: 128 * 1024 * 1024 };
export class TooLarge extends Error {}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (text: string) =>
  text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => {
    if (name) return NAMED[name] ?? all;
    const code = hex ? Number.parseInt(hex, 16) : Number(dec);
    return code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });

const attribute = (tag: string, name: string) => {
  const found = new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
  return found === undefined ? undefined : decode(found);
};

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
  const lines: string[] = [];
  let now = "";
  let reading = !text;
  let skipped = 0;
  for (const [, tag = "", words = ""] of xml.matchAll(/<([^>]*)>([^<]*)/g)) {
    const name = /^\/?([^\s/>]+)/.exec(tag)?.[1] ?? "";
    const closes = tag.startsWith("/");
    const empty = tag.endsWith("/");
    if (skip?.test(name) && !empty) skipped = Math.max(0, skipped + (closes ? -1 : 1));
    if (skipped) continue;
    if (/^(w:tab|text:tab)$/.test(name) && !closes) now += "\t";
    else if (/^(w:br|w:cr|a:br|text:line-break)$/.test(name) && !closes) now += "\n";
    else if (name === "text:s" && !closes) now += " ".repeat(Number(attribute(tag, "text:c") ?? 1));
    if (text?.test(name)) reading = !closes && !empty;
    if (closes && line.test(name)) {
      lines.push(...now.split("\n"));
      now = "";
    }
    if (reading) now += decode(words);
  }
  if (now.trim()) lines.push(now);
  return lines.map((l) => l.trimEnd());
}

const WORD: Reading = { text: /^w:t$/, skip: /^(mc:Fallback|w:del)$/, line: /^w:p$/ };
const DRAWING: Reading = { text: /^a:t$/, skip: /^mc:Fallback$/, line: /^a:p$/ };
const OPEN: Reading = { skip: /^text:tracked-changes$/, line: /^(text:p|text:h)$/ };

type Read = (path: string) => string;

/** The targets of a part's relationships, by id, as paths in the archive. */
function targets(read: Read, part: string): Map<string, string> {
  const at = part.lastIndexOf("/");
  const folder = part.slice(0, at);
  const rels = read(`${folder}/_rels/${part.slice(at + 1)}.rels`);
  return new Map(
    [...rels.matchAll(/<Relationship\s[^>]*>/g)].map(([tag]) => {
      const target = attribute(tag, "Target") ?? "";
      const path = target.startsWith("/")
        ? target.slice(1)
        : new URL(target, `file:///${folder}/`).pathname.slice(1);
      return [attribute(tag, "Id") ?? "", path];
    }),
  );
}

function word(read: Read, names: string[]): string[] {
  const lines = linesOf(read("word/document.xml"), WORD);
  for (const name of names.filter((n) =>
    /^word\/(header|footer|footnotes|endnotes|comments)\d*\.xml$/.test(n),
  )) {
    const more = linesOf(read(name), WORD).filter((l) => l.trim());
    if (more.length) lines.push("", `[${name.slice(5, -4)}]`, ...more);
  }
  return lines;
}

function workbook(read: Read): string[] {
  const shared = [...read("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map(
    ([, item = ""]) => cellText(item),
  );
  const paths = targets(read, "xl/workbook.xml");
  return [...read("xl/workbook.xml").matchAll(/<sheet\s[^>]*>/g)].flatMap(([tag], i) => {
    const sheet = read(paths.get(attribute(tag, "r:id") ?? "") ?? "");
    const cells = [...sheet.matchAll(/<c\s([^>]*[^/>])>([\s\S]*?)<\/c>/g)].flatMap(
      ([, head = "", body = ""]) => {
        const type = attribute(` ${head}`, "t");
        const raw = decode(/<v[^>]*>([^<]*)<\/v>/.exec(body)?.[1] ?? "");
        const value =
          type === "s" ? shared[Number(raw)] : type === "inlineStr" ? cellText(body) : raw;
        const formula = decode(/<f[^>]*>([^<]*)<\/f>/.exec(body)?.[1] ?? "");
        if (!value && !formula) return [];
        const shown = (value ?? "").replace(/\r?\n/g, " ");
        return [`${attribute(` ${head}`, "r")}: ${shown}${formula ? `  (=${formula})` : ""}`];
      },
    );
    return [...(i ? [""] : []), `[${attribute(tag, "name")}]`, ...cells];
  });
}

/** A string of a workbook: its runs of text, without the reading aid East Asian text carries. */
const cellText = (xml: string) =>
  [...xml.replace(/<rPh\s[\s\S]*?<\/rPh>/g, "").matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)]
    .map(([, words = ""]) => decode(words))
    .join("");

function slides(read: Read): string[] {
  const paths = targets(read, "ppt/presentation.xml");
  return [...read("ppt/presentation.xml").matchAll(/<p:sldId\s[^>]*>/g)].flatMap(([tag], i) => {
    const slide = paths.get(attribute(tag, "r:id") ?? "") ?? "";
    const notes = [...targets(read, slide).values()].find((t) => t.includes("/notesSlides/"));
    const said = notes ? linesOf(read(notes), DRAWING).filter((l) => l.trim()) : [];
    return [
      ...(i ? [""] : []),
      `[${i + 1}]`,
      ...linesOf(read(slide), DRAWING).filter((l) => l.trim()),
      ...(said.length ? ["[notes]", ...said] : []),
    ];
  });
}

/** The extensions `officeText` reads. */
export const OFFICE = /\.(doc[xm]|dot[xm]|xls[xm]|pptx|od[tsp]|ot[tp])$/i;

/** An Office document's text; undefined when the bytes are no such document. */
export function officeText(bytes: Uint8Array): string | undefined {
  let size = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: ({ name, originalSize }) => {
        if (!/\.(xml|rels)$/.test(name)) return false;
        size += originalSize;
        if (size > LIMITS.size) throw new TooLarge();
        return true;
      },
    });
  } catch (e) {
    if (e instanceof TooLarge) throw e;
    return undefined;
  }
  const names = Object.keys(files).sort();
  const read: Read = (path) => {
    const file = files[path];
    return file ? strFromU8(file) : "";
  };
  const lines = files["word/document.xml"]
    ? word(read, names)
    : files["xl/workbook.xml"]
      ? workbook(read)
      : files["ppt/presentation.xml"]
        ? slides(read)
        : files["content.xml"]
          ? linesOf(read("content.xml"), OPEN)
          : undefined;
  return lines?.join("\n");
}
