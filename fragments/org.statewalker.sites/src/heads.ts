// What stands above some words of a file: how it begins, and the headings they are under. They say
// what the words are about ("Nordic Roofing", "Meeting of 11 February 2026"), so whoever checks a
// statement sees them beside the words. No quote may rest on them alone.

import type { DocumentPiece } from "@statewalker/fragment.build/api";

const LONGEST = 200;
/** How much of its beginning tells who and what a document speaks of: "between Claire Dubois (the
 * owner) and Oakfield Builders (the contractor)". */
const OPENING = 400;

/** A line's words, without the marks of a heading or the bars of a table. */
const wordsOf = (line: string) =>
  line
    .replace(/^\s{0,3}#{1,6}\s+/, "")
    .replace(/\s*\|\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const HEADING = /^\s{0,3}(#{1,6})\s+(\S.*)$/;

/** At most `length` letters, and no half of a word or a number. Words without spaces between them
 * (Chinese, Japanese) are cut anywhere but in a number. */
function cut(text: string, length: number): string {
  if (text.length <= length) return text;
  const start = text.slice(0, length);
  return start.replace(/\S*$/, "").trim() || start.replace(/[\d.,]*$/, "");
}

/** The names of a data file's columns. */
const COLUMNS = /^`{3,}[ct]sv\n(.*)/;

function openingOf(pieces: readonly Pick<DocumentPiece, "text" | "code" | "place">[]): string {
  const [first] = pieces;
  if (first?.code) return cut(COLUMNS.exec(first.text)?.[1] ?? "", LONGEST);
  // a title alone is a piece of its own: the words below the next heading belong to the opening too,
  // but those of another sheet do not
  const lines: string[] = [];
  let length = 0;
  for (const { text, code, place } of pieces) {
    if (code || length > OPENING || place?.sheet !== first?.place?.sheet) break;
    const more = text
      .split("\n")
      .map(wordsOf)
      .filter((line) => /[\p{L}\p{N}]/u.test(line));
    lines.push(...more);
    length += more.join(" / ").length;
  }
  return cut(lines.join(" / "), OPENING);
}

/** How the document begins, and the headings above `section`, outermost first. `pieces`: all
 * those of the document, in order. */
export function headsOf(
  pieces: readonly Pick<DocumentPiece, "section" | "part" | "text" | "code" | "place" | "title">[],
  section: string,
): string[] {
  const at = pieces.findIndex((p) => p.section === section);
  if (at < 0) return [];
  const above: { level: number; text: string }[] = [];
  for (const { part, text, code } of pieces.slice(0, at + 1)) {
    const [, marks, title] = (!part && !code && HEADING.exec(text.split("\n", 1)[0] ?? "")) || [];
    if (!marks || !title) continue;
    while ((above.at(-1)?.level ?? 0) >= marks.length) above.pop();
    above.push({ level: marks.length, text: title });
  }
  const { sheet } = pieces[at]?.place ?? {};
  const all = [...above.map((h) => h.text), sheet ?? ""].map((line) => cut(wordsOf(line), LONGEST));
  return [...new Set([openingOf(pieces), ...all].filter(Boolean))];
}
