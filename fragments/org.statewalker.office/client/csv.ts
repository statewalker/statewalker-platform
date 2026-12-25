// A CSV or TSV file as a workbook of one sheet, so that it is shown in the same grid as an Excel
// file. Every value stays the text it is in the file ("007", "1e5", "2024-01-02").

import { strToU8, zipSync } from "fflate";

/** The file's text: UTF-8 or UTF-16 by its mark, else UTF-8, else Windows-1252 (Excel's own CSV). */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/**
 * The separator: the candidate found most often in the first line, outside quotes. Commas that all
 * stand between digits, on a line with another candidate, are decimal marks ("1,5;2,5").
 */
function separatorOf(text: string): string {
  const counts = new Map([",", ";", "\t", "|"].map((c) => [c, 0]));
  let quoted = false;
  let decimal = true;
  for (let i = 0; i < text.length; i++) {
    const c = text[i] as string;
    if (c === '"') quoted = !quoted;
    else if (!quoted && (c === "\n" || c === "\r")) break;
    else if (!quoted && counts.has(c)) {
      counts.set(c, (counts.get(c) ?? 0) + 1);
      if (c === ",") decimal &&= /^\d,\d$/.test(text.slice(Math.max(0, i - 1), i + 2));
    }
  }
  if (decimal && [";", "\t", "|"].some((c) => counts.get(c))) counts.delete(",");
  return [...counts].reduce((best, next) => (next[1] > best[1] ? next : best))[0];
}

/** The rows of a CSV text (RFC 4180: quoted fields, doubled quotes, line breaks in quotes). */
export function parseCsv(text: string): string[][] {
  const separator = separatorOf(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let i = 0;
  while (i < text.length) {
    let value = "";
    if (text[i] === '"') {
      for (i++; i < text.length; i++) {
        const end = text.indexOf('"', i);
        value += text.slice(i, end < 0 ? text.length : end);
        i = end < 0 ? text.length : end + 1;
        if (text[i] !== '"') break;
        value += '"';
      }
    }
    const start = i;
    while (i < text.length && text[i] !== separator && text[i] !== "\n" && text[i] !== "\r") i++;
    row.push(value + text.slice(start, i));
    if (text[i] === separator) {
      i++;
      if (i < text.length) continue;
      row.push("");
    } else if (text[i] === "\r" && text[i + 1] === "\n") i += 2;
    else i++;
    rows.push(row);
    row = [];
  }
  return rows;
}

/** The row (from 1) a line of the text (from 1) is in: a quoted field may hold line breaks. */
export function rowOfLine(rows: readonly string[][], line: number): number {
  let next = 1;
  for (const [i, row] of rows.entries()) {
    next += 1;
    for (const value of row) next += value.match(/\r\n?|\n/g)?.length ?? 0;
    if (line < next) return i + 1;
  }
  return Math.max(1, rows.length);
}

const letters = (column: number): string =>
  (column >= 26 ? letters(Math.floor(column / 26) - 1) : "") +
  String.fromCharCode(65 + (column % 26));

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;" };
const escapeXml = (value: string) =>
  value
    // characters XML has no way to write
    // biome-ignore lint/suspicious/noControlCharactersInRegex: they are what is removed
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .replace(/[&<>]/g, (c) => ESCAPES[c] as string);

/** Excel's own limits: what a sheet can hold. */
const MAX_ROWS = 1_048_576;
const MAX_COLUMNS = 16_384;
/** The longest sheet made, in characters of its XML: the browser refuses a string twice as long. */
const MAX_XML = 256 * 1024 * 1024;

/** A workbook (.xlsx) of one sheet holding `rows` as text; undefined when no sheet can hold them. */
export function workbookOf(rows: string[][]): Uint8Array | undefined {
  const width = rows.reduce((most, row) => Math.max(most, row.length), 0);
  if (rows.length > MAX_ROWS || width > MAX_COLUMNS) return undefined;
  const widths = Array.from({ length: width }, () => 8);
  for (const row of rows.slice(0, 200))
    row.forEach((value, c) => {
      widths[c] = Math.min(60, Math.max(widths[c] as number, value.length + 2));
    });
  const names = widths.map((_, c) => letters(c));
  const cols = widths
    .map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`)
    .join("");
  const lines: string[] = [];
  let size = 0;
  for (const [r, row] of rows.entries()) {
    const cells = row.map((value, c) =>
      value === ""
        ? ""
        : `<c r="${names[c]}${r + 1}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`,
    );
    const line = `<row r="${r + 1}">${cells.join("")}</row>`;
    size += line.length;
    if (size > MAX_XML) return undefined;
    lines.push(line);
  }
  const data = lines.join("");
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const office = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const rels = "http://schemas.openxmlformats.org/package/2006/relationships";
  const types = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  return zipSync(
    {
      "[Content_Types].xml": strToU8(
        `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="${types}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${types}.worksheet+xml"/></Types>`,
      ),
      "_rels/.rels": strToU8(
        `${head}<Relationships xmlns="${rels}"><Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      ),
      "xl/workbook.xml": strToU8(
        `${head}<workbook xmlns="${main}" xmlns:r="${office}"><sheets><sheet name="CSV" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      ),
      "xl/_rels/workbook.xml.rels": strToU8(
        `${head}<Relationships xmlns="${rels}"><Relationship Id="rId1" Type="${office}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
      ),
      "xl/worksheets/sheet1.xml": strToU8(
        `${head}<worksheet xmlns="${main}">${cols ? `<cols>${cols}</cols>` : ""}<sheetData>${data}</sheetData></worksheet>`,
      ),
    },
    { level: 1 },
  );
}
