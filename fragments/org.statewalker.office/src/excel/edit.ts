// What a `DocumentEditor` changes in an Excel workbook: cells by their names, rows under the last
// one, new sheets. Styles, charts, and the sheets that are not named stay as they are.

import type { ChangedPlace, DocumentEdit, EditedDocument } from "@statewalker/system.files/api";
import { NotEdited } from "@statewalker/system.files/content";
import { type NamedCells, rowsShown } from "../table.js";
import { areaOf, nameOf } from "./formula.js";
import { type CellValue, type Sheet, Workbook } from "./workbook.js";

export function editExcel(bytes: Uint8Array, edits: readonly DocumentEdit[]): EditedDocument {
  const book = new Workbook(bytes);
  if (book.file.signed)
    throw new NotEdited("cannot-change", { edit: 1, what: "a signed workbook" });
  const places: ChangedPlace[] = [];
  const sheetFor = (name: string | undefined, edit: number): Sheet => {
    const sheet = book.sheet(name);
    if (!sheet) throw new NotEdited("no-sheet", { edit, sheet: name ?? "" });
    return sheet;
  };
  const said = (sheet: Sheet, row: number, column: number) => {
    const { text, formula } = book.read(sheet, row, column);
    return formula ? `${formula}${text ? ` (${text})` : ""}` : text;
  };
  const fill = (
    sheet: Sheet,
    rows: readonly (readonly CellValue[])[],
    edit: number,
    from = { row: 1, column: 0 } as { row: number; column: number; like?: number },
  ) => {
    for (const [r, row] of rows.entries())
      for (const [c, value] of row.entries()) {
        const column = from.column + c;
        const like = from.like && book.styleOf(sheet, from.like, column);
        if (value !== "" || like !== undefined)
          book.set(sheet, from.row + r, column, value, edit, like);
      }
  };
  for (const [i, edit] of edits.entries()) {
    const n = i + 1;
    book.file.tick();
    if (edit.do === "set-cells") {
      const sheet = sheetFor(edit.sheet, n);
      for (const { cell, value } of edit.cells) {
        const area = areaOf(cell);
        if (!area) throw new NotEdited("no-cell", { edit: n });
        const { row, column } = area;
        const before = said(sheet, row, column);
        book.set(sheet, row, column, value, n);
        const after = said(sheet, row, column);
        if (before !== after)
          places.push({ edit: n, where: `${sheet.name}!${nameOf(row, column)}`, before, after });
      }
    } else if (edit.do === "add-rows") {
      const sheet = sheetFor(edit.sheet, n);
      const end = book.end(sheet, n);
      fill(sheet, edit.rows, n, end);
      const last = end.row + edit.rows.length - 1;
      if (end.table) book.extend(end.table, last);
      places.push({
        edit: n,
        where: `${sheet.name}, ${last > end.row ? `rows ${end.row}–${last}` : `row ${last}`}`,
        after: rowsShown(edit.rows),
      });
    } else if (edit.do === "add-sheet") {
      const sheet = book.addSheet(edit.sheet, n);
      fill(sheet, edit.rows ?? [], n);
      book.widen(sheet);
      places.push({
        edit: n,
        where: `A new sheet: ${edit.sheet}`,
        after: rowsShown(edit.rows ?? []),
      });
    } else
      throw new NotEdited("cannot-change", {
        edit: n,
        what: "a workbook: `set-cells`, `add-rows` and `add-sheet` change it",
      });
  }
  const { bytes: made, stale } = book.write();
  return { bytes: made, places, left: [], ...(stale ? { stale } : {}) };
}

/** The sheets of a workbook, and the cells of one of them by their names; no cells when it has no
 * such sheet. */
export function excelCells(
  bytes: Uint8Array,
  name: string | undefined,
): { sheets: string[]; sheet?: string; cells?: NamedCells } {
  const book = new Workbook(bytes);
  const sheets = book.sheets.filter(({ data }) => data).map((s) => s.name);
  const sheet = book.sheet(name);
  if (!sheet) return { sheets };
  return {
    sheets,
    sheet: sheet.name,
    cells: {
      rows: sheet.filledRows(),
      filled: (row) => sheet.filled(row),
      text: (row, column) => {
        const { text, formula } = book.read(sheet, row, column);
        return formula ? `${formula}${text ? ` → ${text}` : ""}` : text;
      },
    },
  };
}
