// From a value to its document: what is asked of the words behind it, and what the document marks.

import { type FoundText, foundIn } from "@statewalker/core.sdk/client";
import { expect, test } from "vitest";
import { evidenceQuery, fileOf, placeOf, wordsIn } from "../client/source.js";
import { Database } from "../src/engine/database.js";
import { nodeDuckDb } from "../src/engine/node.js";

const columns = ["who", "price", "_file", "_row"].map((name) => ({ name, type: "text" as const }));
const row = ["O'Hara", "13900", "notes/the offers/o'hara.md", 0];

test("a row leads to its file, and a value to its words", () => {
  expect(fileOf(columns, row)).toBe("resource://notes/the%20offers/o'hara.md");
  expect(fileOf(columns, ["x", "1", null, 0])).toBeUndefined();
  expect(evidenceQuery(columns, row, 1)).toBe(
    "select quote, min(section) as section, min(page) as page from _evidence where _file = 'notes/the offers/o''hara.md' and field = 'price' and _row = 0 group by quote limit 2",
  );
  expect(evidenceQuery(columns.slice(0, 3), row, 0)).not.toContain("_row");
  const kept = ["quote", "section", "page"].map((name) => ({ name, type: "text" as const }));
  expect(wordsIn(kept, ["13900 euros", "The Price", 2])).toEqual({
    quote: "13900 euros",
    section: "The Price",
    page: 2,
  });
  expect(wordsIn(kept, ["13900 euros", null, null])).toEqual({ quote: "13900 euros" });
  expect(wordsIn(kept, [null, "The Price", 2])).toBeUndefined();
});

test("the words are found where the document breaks its lines elsewhere", () => {
  const quote = "price is 13.900 (all\nin)";
  // each kind of document goes by its sections, its pages, its slides or its sheets
  expect(placeOf({ quote, section: "The Price!", page: 2 })).toMatchObject({
    section: "the-price",
    page: 2,
    slide: 2,
  });
  const { section, found } = placeOf({ quote });
  expect(section).toBe("");
  expect(foundIn("The total price is\n13.900 (all in).", found as FoundText)).toEqual([
    { from: 10, to: 34 },
  ]);
  expect(foundIn("price is 13x900 (all in)", found as FoundText)).toEqual([]);
});

test("a value has the words of its own table and row, or none", async () => {
  const given = `table,_file,_row,field,quote,section,page
invoices,n/a.md,0,total,Total: 100,,
lines,n/a.md,0,total,Nails: 7,,
lines,n/a.md,1,total,Wood: 93,Goods,2
`;
  const db = await Database.open(await nodeDuckDb(), [
    { name: "_evidence.csv", bytes: new TextEncoder().encode(given) },
  ]);
  const named = (...names: string[]) => names.map((name) => ({ name, type: "text" as const }));
  const tables = [
    { name: "invoices", columns: named("supplier", "total", "_file", "_row") },
    { name: "lines", columns: named("item", "total", "_file", "_row") },
  ];
  const words = async (names: string[], row: unknown[]) => {
    const query = evidenceQuery(named(...names), row, names.indexOf("total"), tables);
    const { columns, rows } = await db.query(query, { rows: 2, time: 20_000 });
    return rows.map((r) => wordsIn(columns, r));
  };
  expect(await words(["item", "total", "_file", "_row"], ["nails", 7, "n/a.md", 0])).toEqual([
    { quote: "Nails: 7" },
  ]);
  expect(await words(["total", "_file", "_row"], [93, "n/a.md", 1])).toEqual([
    { quote: "Wood: 93", section: "Goods", page: 2 },
  ]);
  // which table, or which row, is not told: two sources, and neither is shown
  expect(await words(["total", "_file", "_row"], [7, "n/a.md", 0])).toHaveLength(2);
  expect(await words(["item", "total", "_file"], ["nails", 7, "n/a.md"])).toHaveLength(2);
});
