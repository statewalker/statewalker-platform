// The cells of a workbook that hold what a search found: read as the search read them
// (src/content), whatever the grid that shows them keeps.

import { type FoundText, foundInParts } from "@statewalker/core.sdk/client";
import { openArchive } from "@statewalker/fragment.compare/archive";
import { excelSheets } from "../src/content/excel.js";
import type { Sheet } from "../src/content/grid.js";
import { Budget, type Source } from "../src/content/model.js";
import { openSheets } from "../src/content/opendocument.js";
import { letters } from "./csv.js";

/** A workbook's sheets; none for one that can't be read. */
function sheetsOf(bytes: ArrayBuffer): Sheet[] {
  try {
    const archive = openArchive(new Uint8Array(bytes));
    if (!archive) return [];
    const source: Source = { archive, budget: new Budget(), name: "" };
    const has = (part: string) => archive.names.includes(part);
    return (has("xl/workbook.xml") ? excelSheets(source) : openSheets(source)) ?? [];
  } catch {
    return [];
  }
}

/** The names of the cells ("B7") of `sheet` (the first without one) between two rows that hold
 * `found`, the one the reader was shown first. `rows`: a CSV's, in place of its bytes. */
export function foundCells(
  { bytes, rows }: { bytes: ArrayBuffer; rows?: string[][] },
  sheet: string | undefined,
  [first, last]: readonly [number, number],
  found: FoundText,
): string[] {
  const held: Sheet["rows"] = rows
    ? rows
        .slice(first - 1, last)
        .map((row, i) => ({ at: first + i, cells: new Map(row.entries()) }))
    : (sheetsOf(bytes).find(({ name }) => sheet === undefined || name === sheet)?.rows ?? []);
  const cells = held
    .filter(({ at }) => at >= first && at <= last)
    .flatMap(({ at, cells }) =>
      [...cells].sort(([a], [b]) => a - b).map(([column, text]) => ({ at, column, text })),
    );
  const { matches, nearest } = foundInParts(
    cells.map(({ text }) => text),
    found,
  );
  // a cell that holds several is named once
  const parts = new Set(matches.map(({ part }) => part));
  const shown = matches[nearest]?.part;
  const order = shown === undefined ? [] : [shown, ...[...parts].filter((part) => part !== shown)];
  return order.flatMap((part) => {
    const cell = cells[part];
    return cell ? [`${letters(cell.column)}${cell.at}`] : [];
  });
}
