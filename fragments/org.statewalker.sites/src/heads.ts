// What stands above some words of a file: its first line, and the headings they are under. They say
// what the words are about ("Nordic Roofing", "Meeting of 11 February 2026"), so whoever checks a
// statement sees them beside the words. No quote may rest on them alone.

import type { DocumentPiece } from "@statewalker/fragment.build/api";

const LONGEST = 200;
const short = (line: string) => line.slice(0, LONGEST);

/** A line's words, without the marks of a heading or the bars of a table. */
const wordsOf = (line: string) =>
  line
    .replace(/^\s{0,3}#{1,6}\s+/, "")
    .replace(/\s*\|\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const HEADING = /^\s{0,3}(#{1,6})\s+(\S.*)$/;

/** The first line of the document, and the headings above `section`, outermost first. `pieces`: all
 * those of the document, in order. */
export function headsOf(
  pieces: readonly Pick<DocumentPiece, "section" | "part" | "text" | "code" | "place" | "title">[],
  section: string,
): string[] {
  const at = pieces.findIndex((p) => p.section === section);
  if (at < 0) return [];
  const first = pieces[0];
  const opening = first?.code
    ? undefined
    : first?.text.split("\n").find((line) => /\p{L}/u.test(line));
  const above: { level: number; text: string }[] = [];
  for (const { part, text, code } of pieces.slice(0, at + 1)) {
    const [, marks, title] = (!part && !code && HEADING.exec(text.split("\n", 1)[0] ?? "")) || [];
    if (!marks || !title) continue;
    while ((above.at(-1)?.level ?? 0) >= marks.length) above.pop();
    above.push({ level: marks.length, text: title });
  }
  const sheet = pieces[at]?.place.sheet;
  const all = [opening ?? "", ...above.map((h) => h.text), sheet ?? ""];
  return [...new Set(all.map((line) => short(wordsOf(line))).filter(Boolean))];
}
