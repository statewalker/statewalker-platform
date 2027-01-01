// An answer as a notebook reads rows: an object for each, dates as dates and numbers as numbers, with
// the columns beside them (`columns`, `schema`), as Observable's own clients give them.

export interface AnswerLike {
  columns: { name: string; type: string }[];
  rows: unknown[][];
}
export type Rows = Record<string, unknown>[] & {
  columns: string[];
  schema: { name: string; type: string }[];
};

/** The engine's words for types (src/engine/values.ts) in Observable's. */
const TYPES: Record<string, string> = {
  number: "number",
  text: "string",
  "true or false": "boolean",
  date: "date",
  "date and time": "date",
  list: "array",
  record: "object",
};
const READ: Record<string, (value: unknown) => unknown> = {
  // one that a number would round comes as its digits
  number: Number,
  // both are of UTC: a date alone is read so, a time is told
  date: (value) => new Date(String(value).replace(/^(\S+) (\S+)$/, "$1T$2Z")),
};

export function rowsOf({ columns, rows }: AnswerLike): Rows {
  const schema = columns.map(({ name, type }) => ({ name, type: TYPES[type] ?? "other" }));
  const objects = rows.map((row) =>
    Object.fromEntries(
      schema.map(({ name, type }, i) => {
        const value = row[i] ?? null;
        return [name, value === null ? null : (READ[type]?.(value) ?? value)];
      }),
    ),
  );
  return Object.assign(objects, { columns: columns.map(({ name }) => name), schema });
}
