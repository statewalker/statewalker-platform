// What an index holds of a file, as pure functions: its sections and their pieces, as the build
// fragment's chain read and cut them, each piece without what its section's title already says.

import type { DocumentPiece, SummaryRow } from "@statewalker/fragment.build/api";
import type { SectionPlace } from "@statewalker/system.files/api";

/** A section of a file, as an index keeps it: its texts are in the index only. */
export interface IndexedSection extends SectionPlace {
  key: string;
  title: string;
}
/** A piece as an index takes it: `<section's number>.<part>`, and the text it is found by. */
export type IndexedBlock = [id: string, content: string];

/** The key of a file's summary among its sections: no section has it, a slug holds no "~". */
export const SUMMARY = "~summary";

/** The longest text answered of a section. */
const TEXT_MAX = 8000;

/** Whether a path is `prefix` or under it ("" holds every path). */
export const at = (prefix: string) => (path: string) =>
  !prefix || path === prefix || path.startsWith(`${prefix}/`);

/** A path's extension, lower case ("md"), "" when none. */
export const extensionOf = (path: string) => {
  const name = path.split("/").pop() ?? "";
  const at = name.lastIndexOf(".");
  return at > 0 ? name.slice(at + 1).toLowerCase() : "";
};

/** A Markdown heading's title, without the hashes that may close it; undefined for another line. Its
 * time grows with the line's length only, whatever the line holds. */
export function headingOf(line: string): string | undefined {
  const marks = /^#{1,6}(?=\s)/.exec(line);
  if (!marks) return undefined;
  const text = line.slice(marks[0].length).trim();
  if (!text) return undefined;
  let end = text.length;
  while (end > 0 && text[end - 1] === "#") end--;
  // hashes only are a title of one
  const title = text.slice(0, end).trimEnd() || "#";
  // U+2028 and U+2029 end a line too
  return /[\u2028\u2029]/.test(title) ? undefined : title;
}

/** A chunk of a text without headings, as it was kept before a section said that it is code. */
const CHUNK = /^p\d+$/;
const isCode = ({ key, code }: { key: string; code?: boolean }) => !!code || CHUNK.test(key);
const FENCE = /^(`{3,})[^`\n]*\n/;
const same = (a: string, b: string) => a.replace(/\s+/g, " ") === b.replace(/\s+/g, " ").trim();

/** A section of code or data without the fence around it; another as it is. */
export function unfenced(section: { key: string; code?: boolean; markdown: string }): string {
  const { markdown } = section;
  const fence = isCode(section) ? FENCE.exec(markdown)?.[1] : undefined;
  if (!fence) return markdown;
  const text = markdown.replace(FENCE, "").trimEnd();
  return text.endsWith(fence) ? text.slice(0, -fence.length).replace(/\n$/, "") : text;
}

/** The start of a section without its heading, or the fence around it. */
function opened(code: boolean, title: string, text: string): string {
  if (code) return text.replace(FENCE, "");
  const end = text.indexOf("\n");
  const line = end < 0 ? text : text.slice(0, end);
  const rest = end < 0 ? "" : text.slice(end + 1);
  const heading = headingOf(line.trimStart());
  if (heading !== undefined) return same(heading, title) ? rest.trim() : text;
  // a heading underlined
  const under = /^ {0,3}(=+|-+)[ \t]*(\n|$)/.exec(rest);
  return under && same(line.trim(), title) ? rest.slice(under[0].length).trim() : text;
}

/** The pieces of a file, each with the text it is found by and shown with. */
export function textsOf(pieces: readonly DocumentPiece[]): DocumentPiece[] {
  let fence: string | undefined;
  return pieces.map((piece, i) => {
    const { section, part, title } = piece;
    const code = isCode({ ...piece, key: section });
    let { text } = piece;
    if (part === 0) {
      fence = code ? FENCE.exec(text)?.[1] : undefined;
      text = opened(code, title, text);
    }
    if (fence && pieces[i + 1]?.section !== section && text.endsWith(fence))
      text = text.slice(0, -fence.length).trimEnd();
    return { ...piece, text };
  });
}

/** What an index takes of a file's pieces, and of its summary where it has one. */
export function indexed(
  pieces: readonly DocumentPiece[],
  summary?: SummaryRow,
): {
  sections: IndexedSection[];
  blocks: IndexedBlock[];
} {
  const sections: IndexedSection[] = [];
  const blocks: IndexedBlock[] = [];
  for (const { section, part, title, place, text } of textsOf(pieces)) {
    if (sections.at(-1)?.key !== section) sections.push({ key: section, title, ...place });
    blocks.push([`${sections.length - 1}.${part}`, `${title}\n${text}`]);
  }
  // the last, so that the numbers of the others do not depend on it
  if (summary) {
    sections.push({ key: SUMMARY, title: "" });
    blocks.push([`${sections.length - 1}.0`, [summary.text, ...summary.topics].join("\n")]);
  }
  return { sections, blocks };
}

/** A section's own text, cut when it is long: with `holding` in it, a piece of it. */
export function sectionText(
  { title, markdown, ...section }: { key: string; title: string; markdown: string; code?: boolean },
  holding = "",
): string {
  let text = opened(isCode(section), title, markdown.trim());
  if (isCode(section) && FENCE.test(markdown.trim())) text = text.replace(/\n?`{3,}$/, "");
  const from = holding ? text.indexOf(holding) : 0;
  return from + holding.length > TEXT_MAX
    ? text.slice(from, from + TEXT_MAX)
    : text.slice(0, TEXT_MAX);
}

const TABLE_RULE = /\|(?:\s*:?-{3,}:?\s*\|)+/g;
/** A snippet without the marks of a table: its cells, separated by dots. `sheet`: it is of a
 * sheet, which is one whole table, also where the cut left its second line out. */
export function untabled(snippet: string, sheet: boolean): string {
  if (!sheet && snippet.search(TABLE_RULE) < 0) return snippet;
  return snippet
    .replace(TABLE_RULE, "|")
    .replace(/\s*\|[\s|]*/g, " · ")
    .replace(/^ · | · $/g, "")
    .trim();
}
