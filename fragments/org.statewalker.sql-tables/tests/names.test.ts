// The name of a table as a query writes it: what the engine keeps for itself is quoted.

import { expect, test } from "vitest";
import { quoted } from "../client/names.js";
import { Database } from "../src/engine/database.js";
import { nodeDuckDb } from "../src/engine/node.js";

test("a name that SQL would take for a word of its own, or can't read, is quoted", async () => {
  const db = await Database.open(await nodeDuckDb(), []);
  const { rows } = await db.query(
    "select keyword_name from duckdb_keywords() where keyword_category in ('reserved', 'type_function')",
    { rows: 1000, time: 20_000 },
  );
  const kept = rows.map(([word]) => String(word));
  expect(kept).toContain("table");
  expect(kept.filter((word) => quoted(word) === word)).toEqual([]);
  expect(["offers", "_files", "Table", 'a "b"', "2027"].map(quoted)).toEqual([
    "offers",
    "_files",
    '"Table"',
    '"a ""b"""',
    '"2027"',
  ]);
});
