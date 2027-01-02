// From a value to its document: the rows of tables that were filled from files name their file in
// `_file`, and `_evidence` beside them holds the words behind each value.

import type { DocumentPlace } from "@statewalker/core.sdk/client";
import { sectionKeys } from "@statewalker/system.files/addresses";
import type { SqlAnswer } from "../src/api.js";

const at = (columns: SqlAnswer["columns"], name: string) =>
  columns.findIndex((c) => c.name.toLowerCase() === name);
const quoted = (text: string) => `'${text.replaceAll("'", "''")}'`;

/** The table with the words behind the values. */
export const EVIDENCE = "_evidence";

/** The column that names the file of a row (`<project>/<path>`), or -1. */
export const fileColumn = (columns: SqlAnswer["columns"]) => at(columns, "_file");

/** The address of the file that `row` is from. */
export function fileOf(columns: SqlAnswer["columns"], row: readonly unknown[]): string | undefined {
  const path = row[fileColumn(columns)];
  return typeof path === "string" && path
    ? `resource://${path.split("/").map(encodeURIComponent).join("/")}`
    : undefined;
}

/** The words that `row` of the table of them holds, and the section and the page they stand in. */
export function wordsIn(columns: SqlAnswer["columns"], row: readonly unknown[]): Words | undefined {
  const [quote, section, page] = ["quote", "section", "page"].map((name) => row[at(columns, name)]);
  if (typeof quote !== "string") return undefined;
  return {
    quote,
    ...(typeof section === "string" && section && { section }),
    ...(Number(page) > 0 && { page: Number(page) }),
  };
}
/** A table and its columns, by their names. */
interface Named {
  name: string;
  columns: readonly { name: string }[];
}
export interface Words {
  quote: string;
  section?: string;
  page?: number;
}

/** The query for the words behind the value of column `i` in `row`, which came from one of `tables`.
 * Two rows of it are two sources: the row's table or its number is not known, and no one of them may
 * be shown for the value's own. */
export function evidenceQuery(
  columns: SqlAnswer["columns"],
  row: readonly unknown[],
  i: number,
  tables: readonly Named[] = [],
) {
  const number = row[at(columns, "_row")];
  // its table is the only one with all these columns
  const from = tables.filter(
    (t) =>
      t.name !== EVIDENCE && columns.every((c) => t.columns.some((own) => own.name === c.name)),
  );
  return [
    `select quote, min(section) as section, min(page) as page from ${EVIDENCE} where _file = ${quoted(String(row[fileColumn(columns)]))}`,
    `and field = ${quoted(columns[i]?.name ?? "")}`,
    ...(number === undefined || number === null ? [] : [`and _row = ${Number(number)}`]),
    ...(from.length === 1 ? [`and "table" = ${quoted(from[0]?.name ?? "")}`] : []),
    "group by quote limit 2",
  ].join(" ");
}

/** The place of the words in their document, which marks them there, however its lines are broken:
 * a kind of document reads of it what it knows, its sections, its pages or its slides. */
export const placeOf = ({ quote, section, page }: Words): DocumentPlace => ({
  section: section ? sectionKeys()(section) : "",
  // a workbook's sections are its sheets
  ...(section && { sheet: section }),
  ...(page && { page, slide: page }),
  found: {
    pattern: quote
      .trim()
      .split(/\s+/)
      .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("\\s+"),
    flags: "iu",
    near: quote,
  },
});
