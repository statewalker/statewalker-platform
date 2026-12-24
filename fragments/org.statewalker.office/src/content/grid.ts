// The cells of a workbook's sheets, whatever its format, as sections: the rows of a sheet in parts,
// each a table under the sheet's first row, so that a part is understood on its own.

import type { ContentDocument } from "@statewalker/system.files/api";
import {
  documentOf,
  MAX_TITLE,
  type SectionSource,
  sectionKeys,
} from "@statewalker/system.files/content";
import { type Budget, type Item, sectionOf } from "./model.js";

/** How many rows a section holds. */
const ROWS = 100;

export interface Sheet {
  name: string;
  /** Its rows that hold something: their number from 1, and their cells' texts by column from 0. */
  rows: { at: number; cells: Map<number, string> }[];
}

export function workbookDocument(sheets: readonly Sheet[], budget: Budget): ContentDocument {
  const nextKey = sectionKeys();
  const sections: SectionSource[] = [];
  for (const { name: whole, rows } of sheets) {
    const name = whole.slice(0, MAX_TITLE);
    const first = rows[0];
    if (!first) continue;
    // the columns nobody uses are left out
    const used = [...new Set(rows.flatMap(({ cells }) => [...cells.keys()]))].sort((a, b) => a - b);
    // the empty cells: the others are counted
    let filled = 0;
    for (const { cells } of rows) filled += cells.size;
    budget.item(used.length * rows.length - filled);
    let repeated = name.length;
    for (const text of first.cells.values()) repeated += text.length;
    const line = ({ cells }: Sheet["rows"][number]) =>
      used.map((column) => {
        const text = cells.get(column);
        return text ? [{ spans: [{ text }] }] : [];
      });
    const key = nextKey(name);
    // counted apart from the first row, which every part repeats
    const body = rows.slice(1);
    for (let i = 0; i === 0 || i < body.length; i += ROWS) {
      const part = body.slice(i, i + ROWS);
      if (i) {
        budget.text(repeated);
        budget.item(used.length);
      }
      const startRow = i ? (part[0]?.at ?? first.at) : first.at;
      const endRow = part.at(-1)?.at ?? first.at;
      const title = i ? `${name} ${startRow}–${endRow}` : name;
      sections.push(
        sectionOf(
          {
            key: i ? nextKey(`${name} ${startRow}`) : key,
            title,
            level: i ? 2 : 1,
            place: { sheet: name, startRow, endRow },
          },
          [
            { spans: [{ text: title }], heading: i ? 2 : 1 },
            { rows: [first, ...part].map(line) } as Item,
          ],
        ),
      );
    }
  }
  return documentOf(sections);
}
