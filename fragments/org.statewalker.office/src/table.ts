// The cells of a sheet or a CSV file, named: a table whose head is the columns' letters, and whose
// first column is the rows' numbers.

import { type Area, areaOf, letters, MAX_COLUMN, MAX_ROW } from "./excel/formula.js";

/** The most rows, columns and letters one answer has. */
const MOST = { rows: 500, columns: 100, letters: 60_000, cell: 2000 };

export interface NamedCells {
  /** The rows that hold something, in order, and their columns. */
  rows: number[];
  filled(row: number): number[];
  text(row: number, column: number): string;
}

const inTable = (text: string) =>
  (text.length > MOST.cell ? `${text.slice(0, MOST.cell)}…` : text)
    .replace(/\|/g, "\\|")
    .replace(/\r?\n/g, "<br>");

/** The cells of `range` ("B2:F40"; all when absent) as Markdown, and where the rest begins;
 * undefined for a range that names no cells. */
export function namedTable(
  { rows, filled, text }: NamedCells,
  range: string | undefined,
): { cells: string; next?: number } | undefined {
  const area: Area | undefined = range
    ? areaOf(range)
    : { row: 1, column: 0, lastRow: MAX_ROW, lastColumn: MAX_COLUMN };
  if (!area) return undefined;
  const inside = rows.filter((row) => row >= area.row && row <= area.lastRow);
  const shown = inside.slice(0, MOST.rows);
  const columns = [...new Set(shown.flatMap(filled))]
    .filter((c) => c >= area.column && c <= area.lastColumn)
    .sort((a, b) => a - b)
    .slice(0, MOST.columns);
  if (!columns.length) return { cells: "" };
  const lines = [
    `| | ${columns.map(letters).join(" | ")} |`,
    `| --- |${" --- |".repeat(columns.length)}`,
  ];
  let size = 0;
  let next = inside[MOST.rows];
  for (const row of shown) {
    const line = `| ${row} | ${columns.map((c) => inTable(text(row, c))).join(" | ")} |`;
    size += line.length;
    // one row at least, however long
    if (size > MOST.letters && lines.length > 2) {
      next = row;
      break;
    }
    lines.push(line);
  }
  return { cells: lines.join("\n"), ...(next === undefined ? {} : { next }) };
}
/** New rows as an approval shows them. */
export const rowsShown = (rows: readonly (readonly unknown[])[]) =>
  rows.map((row) => row.map((v) => inTable(String(v))).join(" | ")).join("\n");
