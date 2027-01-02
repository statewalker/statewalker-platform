// A CSV or TSV file as a workbook of one sheet, so that it is shown in the same grid as an Excel
// file. Every value stays the text it is in the file ("007", "1e5", "2024-01-02"), as
// `@statewalker/system.files/csv` reads it.

import { strToU8, zipSync } from "fflate";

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

/** A column's name, from 0: "A", "AB". */
export const letters = (column: number): string =>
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
