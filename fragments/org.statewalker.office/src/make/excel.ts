// An Excel workbook made from Markdown: a sheet for each table, named by the heading over it. What
// is written as a number, a percentage or a date is one there; all else is text, so nothing in the
// Markdown becomes a formula. A text without tables is a sheet of its lines.

import type { ContentBlock } from "@statewalker/system.files/api";
import { letters } from "../excel/formula.js";
import { escaped } from "../word/tree.js";
import { NewFile, OFFICE } from "./package.js";
import { blocksOf, headingOf, insideOf, Left, linksOf, tableOf, widthOf, wordsOf } from "./text.js";

const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
/** What one cell, one sheet and one name may hold: Excel's own limits. */
const LIMITS = {
  cell: 32_767,
  name: 31,
  rows: 1_048_576,
  columns: 16_384,
  links: 60_000,
  href: 2079,
};
/** The cell styles, by their place in `STYLES`. */
const STYLE = { text: 1, head: 2, link: 3, date: 4, number: 5 } as const;
/** How many digits after the point a number may have, to stay one: each count has its two styles, so
 * that "3.50" is shown as it is written. */
const DECIMALS = 6;
const TOP = 'applyAlignment="1"><alignment vertical="top"/></xf>';
const digits = (n: number) => `0${n ? `.${"0".repeat(n)}` : ""}`;
const COUNTS = Array.from({ length: DECIMALS + 1 }, (_, n) => n);

const STYLES = `<styleSheet xmlns="${MAIN}"><numFmts count="${1 + 2 * COUNTS.length}"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/>${COUNTS.map((n) => `<numFmt numFmtId="${170 + n}" formatCode="${digits(n)}"/><numFmt numFmtId="${180 + n}" formatCode="${digits(n)}%"/>`).join("")}</numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><u/><sz val="11"/><color rgb="FF0563C1"/><name val="Calibri"/><family val="2"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE7E9ED"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${5 + 2 * COUNTS.length}">${[
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
  '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>',
  '<xf numFmtId="49" fontId="1" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>',
  '<xf numFmtId="49" fontId="2" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>',
  `<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" ${TOP}`,
  ...COUNTS.flatMap((n) =>
    [170, 180].map(
      (from) =>
        `<xf numFmtId="${from + n}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" ${TOP}`,
    ),
  ),
].join(
  "",
)}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

interface Value {
  text: string;
  /** An address the whole cell links to. */
  href?: string;
  head?: boolean;
  /** A text, also where it reads as a number or a date. */
  plain?: boolean;
}
interface Sheet {
  name: string;
  rows: Value[][];
  heads: number;
}

/** `text` cut to `most` letters, with no half of a letter at the end. */
const cut = (text: string, most: number) =>
  text.length > most ? text.slice(0, most).replace(/[\ud800-\udbff]$/, "") : text;

/** A name Excel takes that no sheet has yet. */
function nameFor(title: string, taken: Set<string>): string {
  const clean = title
    .replace(/[\p{Cc}[\]:*?/\\]/gu, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s']+|[\s']+$/g, "");
  // Excel keeps this name for itself
  const wanted = !clean || /^history$/i.test(clean) ? `Sheet ${taken.size + 1}` : clean;
  let name = cut(wanted, LIMITS.name).replace(/[\s']+$/, "");
  for (let n = 2; taken.has(name.toLowerCase()); n++)
    name = `${cut(wanted, LIMITS.name - ` (${n})`.length).trimEnd()} (${n})`;
  taken.add(name.toLowerCase());
  return name;
}

const DAY = 86_400_000;
/** What a text is to Excel: only what reads the same in every language, and loses nothing. "007" and
 * "1,200" stay as they are written. */
function typed(text: string): { value: string; style: number } | undefined {
  const [, number, decimals = "", percent] =
    /^(-?(?:0|[1-9]\d*)(?:\.(\d+))?)(%)?$/.exec(text) ?? [];
  if (number !== undefined) {
    // Excel keeps 15 digits of a number
    if (number.replace(/\D/g, "").length > 15 || decimals.length > DECIMALS) return undefined;
    const style = STYLE.number + 2 * decimals.length;
    if (!percent) return { value: number, style };
    return { value: String(Number((Number(number) / 100).toPrecision(15))), style: style + 1 };
  }
  const [, year] = /^(\d{4})-\d\d-\d\d$/.exec(text) ?? [];
  const at = year === undefined ? Number.NaN : Date.parse(`${text}T00:00:00Z`);
  // Excel counts from 1900, with a day too many in its first two months
  if (Number.isNaN(at) || at < Date.UTC(1900, 2, 1)) return undefined;
  if (new Date(at).toISOString().slice(0, 10) !== text) return undefined;
  return { value: String(at / DAY + 25_569), style: STYLE.date };
}

/** The words of a cell, and where it leads when all of it is one link. */
function cellOf(blocks: readonly ContentBlock[]): Value {
  const text = blocks.map(wordsOf).join("\n").trim();
  const only = blocks.length === 1 ? (blocks[0] as ContentBlock) : undefined;
  if (!only || !text) return { text };
  const links = linksOf(only);
  const spans = (only.children as { text?: string; marks?: string[] }[]).filter((s) =>
    s.text?.trim(),
  );
  const [first, ...others] = spans.map((s) => (s.marks ?? []).find((m) => links.has(m)));
  const href = first && others.every((m) => m === first) ? links.get(first) : undefined;
  return { text, ...(href && { href }) };
}

/** The tables of `blocks`, each with the heading over it, and whether they hold other text. */
function tablesOf(blocks: readonly ContentBlock[]) {
  const tables: { title: string; block: ContentBlock }[] = [];
  let title = "";
  let text = false;
  const walk = (all: readonly ContentBlock[]) => {
    for (const block of all) {
      if (block._type === "table") tables.push({ title, block });
      else if (headingOf(block)) title = wordsOf(block);
      else if (block._type === "callout") walk(insideOf(block));
      else if (block._type !== "horizontal-rule") text = true;
    }
  };
  walk(blocks);
  return { tables, text };
}

/** The lines of a text without tables. */
function linesOf(blocks: readonly ContentBlock[]): Value[][] {
  return blocks.flatMap((block): Value[][] => {
    if (block._type === "callout") return linesOf(insideOf(block));
    if (block._type === "code")
      return String(block.code ?? "")
        .split("\n")
        .map((text) => [{ text }]);
    if (block._type !== "block") return [];
    const value = cellOf([block]);
    if (!value.text) return [];
    if (block.listItem)
      value.text = `${"  ".repeat(Math.max(0, (Number(block.level) || 1) - 1))}• ${value.text}`;
    return [[{ ...value, ...(headingOf(block) && { head: true }) }]];
  });
}

function hasPicture(blocks: readonly ContentBlock[]): boolean {
  return blocks.some(
    (b) =>
      b._type === "image" ||
      (b.children as { _type?: string }[] | undefined)?.some?.((s) => s._type === "image") ||
      (b._type === "callout" && hasPicture(insideOf(b))) ||
      (b._type === "table" &&
        tableOf(b).rows.some((row) => row.some(({ value }) => hasPicture(value)))),
  );
}

export function makeExcel(markdown: string): { bytes: Uint8Array; left: string[] } {
  const blocks = blocksOf(markdown);
  const left = new Left();
  const taken = new Set<string>();
  const { tables, text } = tablesOf(blocks);
  if (tables.length && text) left.add("the text outside the tables");
  if (hasPicture(blocks)) left.add("the pictures");
  const sheets: Sheet[] = tables.map(({ title, block }) => {
    const { rows, heads } = tableOf(block);
    return {
      name: nameFor(title, taken),
      rows: rows.map((row) => row.map(({ value }) => cellOf(value))),
      heads,
    };
  });
  if (!sheets.length) {
    const title = blocks.find((b) => headingOf(b));
    sheets.push({
      name: nameFor(title ? wordsOf(title) : "", taken),
      rows: linesOf(blocks),
      heads: 0,
    });
  }
  return { bytes: bookOf(sheets, left), left: left.all };
}

/** A table of its own sheet: its columns, and its cells as texts, "" for an empty one. Those of a
 * `typed` column are numbers and dates where Excel can hold them whole. */
export interface ExcelTable {
  name: string;
  columns: readonly { name: string; typed?: boolean }[];
  rows: readonly (readonly string[])[];
}

/** Tables as a workbook, a sheet for each. A text that begins as a formula does stays a text. */
export function excelOf(tables: readonly ExcelTable[]): Uint8Array {
  const taken = new Set<string>();
  return bookOf(
    tables.map(({ name, columns, rows }) => ({
      name: nameFor(name, taken),
      rows: [
        columns.map((c) => ({ text: c.name })),
        ...rows.map((row) => row.map((text, i) => ({ text, plain: !columns[i]?.typed }))),
      ],
      heads: 1,
    })),
    new Left(),
  );
}

function bookOf(sheets: readonly Sheet[], left: Left): Uint8Array {
  const file = new NewFile("xl/workbook.xml");
  const listed = sheets.map((sheet, i) => {
    const part = `xl/worksheets/sheet${i + 1}.xml`;
    file.add(part, "spreadsheetml.worksheet", sheetXml(sheet, part, file, left, i === 0));
    const id = file.relate("xl/workbook.xml", "worksheet", part);
    return `<sheet name="${escaped(sheet.name)}" sheetId="${i + 1}" r:id="${id}"/>`;
  });
  file.add("xl/styles.xml", "spreadsheetml.styles", STYLES);
  file.relate("xl/workbook.xml", "styles", "xl/styles.xml");
  file.add(
    "xl/workbook.xml",
    "spreadsheetml.sheet.main",
    `<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${listed.join("")}</sheets></workbook>`,
  );
  return file.bytes();
}

function sheetXml(sheet: Sheet, part: string, file: NewFile, left: Left, first: boolean): string {
  const { heads } = sheet;
  if (sheet.rows.length > LIMITS.rows || (sheet.rows[0]?.length ?? 0) > LIMITS.columns)
    left.add(`the rows and columns of "${sheet.name}" past what Excel holds`);
  const rows = sheet.rows.slice(0, LIMITS.rows).map((row) => row.slice(0, LIMITS.columns));
  const widths: number[] = [];
  const links: string[] = [];
  const lines = rows.map((row, r) => {
    const cells = row.map(({ text, href: address, head, plain }, c) => {
      if (!text) return "";
      const href = address && address.length <= LIMITS.href ? address : undefined;
      if (address && !href) left.add("a link longer than Excel takes");
      const at = `${letters(c)}${r + 1}`;
      widths[c] = Math.max(widths[c] ?? 0, ...text.split("\n").map(widthOf));
      if (href && links.length < LIMITS.links)
        links.push(`<hyperlink ref="${at}" r:id="${file.relate(part, "hyperlink", href, true)}"/>`);
      const heading = head || r < heads;
      const as = heading || href || plain ? undefined : typed(text);
      if (as) return `<c r="${at}" s="${as.style}"><v>${as.value}</v></c>`;
      if (text.length > LIMITS.cell) left.add(`the end of ${at} of "${sheet.name}"`);
      const style = heading ? STYLE.head : href ? STYLE.link : STYLE.text;
      return `<c r="${at}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escaped(cut(text, LIMITS.cell))}</t></is></c>`;
    });
    return `<row r="${r + 1}">${cells.join("")}</row>`;
  });
  const columns = Array.from(
    { length: rows.reduce((n, r) => Math.max(n, r.length), 0) },
    (_, c) => {
      const width = Math.min(60, Math.max(10, (widths[c] ?? 0) + 3));
      return `<col min="${c + 1}" max="${c + 1}" width="${width}" customWidth="1"/>`;
    },
  );
  // the head stays in sight, and sorts and filters what is under it
  const pane = heads
    ? `<pane ySplit="${heads}" topLeftCell="A${heads + 1}" activePane="bottomLeft" state="frozen"/>`
    : "";
  const filter =
    heads && rows.length > heads
      ? `<autoFilter ref="A${heads}:${letters(columns.length - 1)}${rows.length}"/>`
      : "";
  return `<worksheet xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheetViews><sheetView${first ? ' tabSelected="1"' : ""} workbookViewId="0">${pane}</sheetView></sheetViews>${columns.length ? `<cols>${columns.join("")}</cols>` : ""}<sheetData>${lines.join("")}</sheetData>${filter}${links.length ? `<hyperlinks>${links.join("")}</hyperlinks>` : ""}</worksheet>`;
}
