// A column changed in the text of a definition, and the words of a value as they are looked for in a
// drawn document.

import { foundIn } from "@statewalker/core.sdk/client";
import { expect, test } from "vitest";
import type { Definition, Field } from "../src/api.js";
import { type ColumnChange, changeColumn } from "../src/columns.js";
import { quotePattern } from "../src/found.js";

const F = (name: string): Field => ({ name, type: "text" });
const given = {
  files: ["notes/in"],
  find: { fields: ["bills.a", "b", "lines"], patterns: ["x"] },
  tables: {
    bills: { fields: [F("a"), F("b"), F("c")] },
    more: { fields: [F("b")] },
    lines: { each: "a line", fields: [F("a")] },
  },
};
const after = (change: ColumnChange, of: object = given) => {
  const { text, missing } = changeColumn(JSON.stringify(of), change) as {
    text: string;
    missing?: string;
  };
  return missing ?? (JSON.parse(text) as Definition);
};
const columns = (change: ColumnChange) =>
  (after(change) as Definition).tables[change.table]?.fields.map((f) => f.name);

test("a column is added, changed in its place, moved and removed", () => {
  const table = "bills";
  expect(columns({ table, put: F("d") })).toEqual(["a", "b", "c", "d"]);
  expect(columns({ table, put: F("d"), at: 1 })).toEqual(["a", "d", "b", "c"]);
  expect(columns({ table, column: "b", put: F("e") })).toEqual(["a", "e", "c"]);
  expect(columns({ table, column: "a", at: 2 })).toEqual(["b", "c", "a"]);
  expect(columns({ table, column: "c", at: 0 })).toEqual(["c", "a", "b"]);
  expect(columns({ table, column: "b" })).toEqual(["a", "c"]);
  expect(after({ table, column: "gone", put: F("e") })).toBe("column");
  expect(after({ table: "toString", put: F("e") })).toBe("table");
});

test("the searches go on with a column's new name, and go with the last one they are for", () => {
  const find = (change: ColumnChange, of?: object) => (after(change, of) as Definition).find;
  const table = "bills";
  expect(find({ table, column: "a", put: F("z") })?.fields).toEqual(["bills.z", "b", "lines"]);
  // "b" stands for that of the other table too
  expect(find({ table, column: "b", put: F("z") })?.fields).toEqual([
    "bills.a",
    "b",
    "bills.z",
    "lines",
  ]);
  expect(find({ table: "lines", column: "a", put: F("z") })?.fields).toEqual(given.find.fields);
  const alone = { ...given, find: { fields: ["a"], patterns: ["x"] } };
  expect(find({ table, column: "a" }, alone)).toBeUndefined();
});

test("the rest of the file stays as it is written", () => {
  const text = `${JSON.stringify(given, null, "\t")}\n`;
  const { text: now } = changeColumn(text, { table: "bills", put: F("d") }) as { text: string };
  expect(changeColumn(now, { table: "bills", column: "d" })).toEqual({ text });
});

test("the words of a value are found where a document is drawn without the signs of Markdown", () => {
  const marks = (quote: string, drawn: string) =>
    foundIn(drawn, quotePattern(quote) ?? { pattern: "^" }).map(({ from, to }) =>
      drawn.slice(from, to),
    );
  expect(marks("is **due** on [3 May](http://x.y/z)", "It is due on 3 May.")).toEqual([
    "is due on 3 May",
  ]);
  // a row of a table: its cells, and no part of another word
  expect(marks("| Total | 1,200.50 |", "Totals\nTotal\n1,200.50\n11,200.50")).toEqual([
    "Total",
    "1,200.50",
  ]);
  expect(marks("- nails 3.50\n- rope 12", "nails 3.50\nrope 12")).toEqual([
    "nails 3.50",
    "rope 12",
  ]);
  expect(marks("one line\nand the next", "one line and the next")).toEqual([
    "one line and the next",
  ]);
  expect(marks("4", "14 or 4")).toEqual(["4"]);
  expect(quotePattern(" — ")).toBeUndefined();
});
