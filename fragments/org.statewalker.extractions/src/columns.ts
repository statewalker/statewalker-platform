// One column of a definition added, changed, moved or removed in the text of its file: all else of the
// file stays as it is written, as far as JSON keeps it.

import type { Definition, Field } from "./api.js";

export interface ColumnChange {
  table: string;
  /** The column that is changed; absent for a new one. */
  column?: string;
  /** What it is from now on; absent: it is moved (`at`), or else removed. */
  put?: Field;
  /** Its place among the columns. */
  at?: number;
}

/** The definition's text with the change in it, or what of it is not there. The text is that of a
 * definition that can be used. */
export function changeColumn(
  text: string,
  { table, column, put, at }: ColumnChange,
): { text: string; missing?: undefined } | { missing: "table" | "column" } {
  const definition = JSON.parse(text) as Definition;
  const own = Object.hasOwn(definition.tables, table) ? definition.tables[table] : undefined;
  if (!own) return { missing: "table" };
  const { fields } = own;
  const was = column === undefined ? fields.length : fields.findIndex((f) => f.name === column);
  if (was < 0) return { missing: "column" };
  const now = put ?? (at === undefined ? undefined : fields[was]);
  fields.splice(was, 1);
  if (now) fields.splice(at ?? was, 0, now);
  if (column !== undefined && now?.name !== column && own.each === undefined)
    seek(definition, table, column, now?.name);
  const indent = /^\s*\{\r?\n([ \t]+)/.exec(text)?.[1] ?? "  ";
  return { text: `${JSON.stringify(definition, null, indent)}\n` };
}

/** What the searches are for names columns too: `column` is called `name` there from now on, or is gone.
 * Searches that were for it alone go with it. */
function seek(definition: Definition, table: string, column: string, name?: string): void {
  const { find, tables } = definition;
  if (!find?.fields) return;
  const now = name === undefined ? [] : [`${table}.${name}`];
  // a name alone stands for the columns of every table that has it
  const others = Object.entries(tables).some(
    ([other, { each, fields }]) =>
      other !== table && each === undefined && fields.some((f) => f.name === column),
  );
  const fields = find.fields.flatMap((given) => {
    if (given === `${table}.${column}`) return now;
    return given === column ? [...(others ? [given] : []), ...now] : [given];
  });
  if (fields.length) find.fields = [...new Set(fields)];
  else delete definition.find;
}
