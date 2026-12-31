// The page's worker and the server part give one answer: the same engine over the same files, a CSV
// file, a Parquet file and the tabs of an Excel file; and what each kind of value is as JSON.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeAll, expect, test, vi } from "vitest";
import { Database, type TableFile } from "../src/engine/database.js";
import { nodeDuckDb } from "../src/engine/node.js";
import { type Asked, servePage, type Told } from "../src/engine/page-worker.js";

const data = (name: string) => readFile(join(import.meta.dirname, "data", name));
const file = async (name: string) => ({ name, bytes: new Uint8Array(await data(name)) });
const LIMITS = { rows: 1000, time: 20_000 };
const TOTAL = "select city, round(sum(amount), 2) from small group by city order by city";
const open = async (...files: TableFile[]) => Database.open(await nodeDuckDb(), files);

/** The page's worker, its engine's files read from the disk. */
function page() {
  const waiting = new Map<number, (told: Told) => void>();
  const scope = {
    onmessage: null as ((event: { data: Asked }) => void) | null,
    postMessage: (told: Told) => waiting.get(told.id)?.(told),
  };
  servePage(scope);
  let last = 0;
  const ask = (question: object) =>
    new Promise<Told>((done) => {
      const id = ++last;
      waiting.set(id, done);
      scope.onmessage?.({ data: { id, ...question } as Asked });
    });
  return { ask, stop: () => scope.onmessage?.({ data: { stop: true } }) };
}
beforeAll(() => {
  vi.stubGlobal("fetch", async (name: string) => {
    const bytes = await readFile(join(import.meta.dirname, "../src/generated", name));
    return new Response(bytes, { headers: { "content-type": "application/wasm" } });
  });
});
const urls = Object.fromEntries(
  ["duckdb", "trampolines", "parquet", "excel", "json"].map((n) => [`${n}.wasm`, `${n}.wasm`]),
);

test("a CSV file, a Parquet file and the page's worker answer the same", async () => {
  const csv = await (await open(await file("small.csv"))).query(TOTAL, LIMITS);
  const parquet = await (await open(await file("small.parquet"))).query(TOTAL, LIMITS);
  expect(csv.rows.length).toBeGreaterThan(3);
  expect(parquet.rows).toEqual(csv.rows);
  const { ask } = page();
  const opened = await ask({ open: { files: [await file("small.csv")], urls } });
  expect(opened).toMatchObject({ value: { tables: [{ name: "small" }] } });
  const { functions } = (opened as { value: { functions: string[] } }).value;
  expect(functions).toEqual(expect.arrayContaining(["sum", "median", "date_trunc"]));
  const told = await ask({ query: { sql: TOTAL, rows: 1000 } });
  expect(told).toMatchObject({ value: { rows: csv.rows, columns: csv.columns } });
});

test("the page's query is stopped, and the next one runs", async () => {
  const { ask, stop } = page();
  await ask({ open: { files: [await file("small.csv")], urls } });
  const endless = ask({
    query: { sql: "select count(*) from range(10000000) a, range(1000000) b", rows: 1 },
  });
  setTimeout(stop, 300);
  expect(await endless).toMatchObject({ problem: { code: "stopped" } });
  expect(await ask({ query: { sql: "select 1", rows: 1 } })).toMatchObject({
    value: { rows: [[1]] },
  });
  expect(await ask({ query: { sql: "selec", rows: 1 } })).toMatchObject({
    problem: { code: "sql" },
  });
});

test("the tabs of an Excel file: the table found under its title, or as it is told", async () => {
  const found = await open(await file("cabin.xlsx"));
  expect(found.tables[0]).toMatchObject({ name: "Budget", sheet: "Budget", range: "A3:B8" });
  const told = await open({ ...(await file("cabin.xlsx")), ranges: { Budget: "A3:B5" } });
  expect(told.tables[0]).toMatchObject({ name: "Budget", range: "A3:B5", rows: 2 });
  await expect(
    open({ name: "old.xlsx", bytes: new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]) }),
  ).rejects.toMatchObject({ code: "old-excel" });
});

test("a query asked while another runs is answered after it", async () => {
  const { ask } = page();
  await ask({ open: { files: [await file("small.csv")], urls } });
  const [first, second] = await Promise.all([
    ask({ query: { sql: "select sum(range) from range(3000000)", rows: 1 } }),
    ask({ query: { sql: "select 2", rows: 1 } }),
  ]);
  expect(first).toMatchObject({ value: { more: false } });
  expect(second).toMatchObject({ value: { rows: [[2]] } });
});

test("a CSV column whose first word stands behind the rows looked at is read as texts", async () => {
  const lines = Array.from({ length: 110_000 }, (_, i) => (i === 109_000 ? "none" : i));
  const bytes = new TextEncoder().encode(`n\n${lines.join("\n")}\n`);
  const db = await open({ name: "a.csv", bytes });
  expect(db.tables[0]).toMatchObject({ rows: 110_000, columns: [{ type: "VARCHAR" }] });
});

test("in an Excel tab the column of several kinds alone is read as texts", async () => {
  const db = await open(await file("mixed.xlsx"));
  expect(db.tables[0]).toMatchObject({
    columns: [
      { name: "day", type: "DATE" },
      { name: "cost", type: "VARCHAR" },
      { name: "due", type: "VARCHAR" },
    ],
    asText: ["cost", "due"],
  });
  expect((await db.query("from Mixed", LIMITS)).rows).toEqual([
    ["2025-12-09", "12.5", "2026-01-15"],
    ["2025-12-10", "none", "soon"],
    ["2025-12-11", "7", "2026-02-01"],
  ]);
});

test("a column that turns to words far down is read whole, as texts", async () => {
  const lines = Array.from({ length: 3000 }, (_, i) => `${i},${i === 2900 ? "none" : i * 2}`);
  const bytes = new TextEncoder().encode(`id,n\n${lines.join("\n")}\n`);
  const db = await open({ name: "a.csv", bytes });
  const got = await db.query("select n from a where id in (1, 2900) order by id", LIMITS);
  expect(got.rows).toEqual([["2"], ["none"]]);
});

test("what is in lists, records and maps, and intervals, are read by their kind", async () => {
  const db = await open({ name: "a.csv", bytes: new TextEncoder().encode("a\n1\n2\n") });
  const { rows } = await db.query(
    `select [1.5, 2.25, null] as v, {'total': sum(a), 'day': date '2026-12-31'} as r,
      map{'a': 1.5, 'b': 2.5} as m, [[timestamp '2026-12-31 10:20:30']] as n,
      timestamp '2026-01-04 02:00' - timestamp '2026-01-01' as i, [interval '-90 minutes'] as j,
      interval '14 months' as k, interval '0 days' as z from a
     union all select [0.5], null, map{}, [], null, null, null, null`,
    LIMITS,
  );
  expect(rows).toEqual([
    [
      [1.5, 2.25, null],
      { total: 3, day: "2026-12-31" },
      { a: 1.5, b: 2.5 },
      [["2026-12-31 10:20:30"]],
      "3 days 02:00:00",
      ["-01:30:00"],
      "1 year 2 months",
      "00:00:00",
    ],
    [[0.5], null, {}, [], null, null, null, null],
  ]);
});

test("values as JSON: large numbers and decimals keep their digits, dates are written out", async () => {
  const db = await open({ name: "a.csv", bytes: new TextEncoder().encode("a\n1\n") });
  const { rows, columns } = await db.query(
    `select 9007199254740993::bigint, 12.50::decimal(10,2), 123456789012345678.25::decimal(20,2),
      -0.05::decimal(4,2), date '2026-12-31', timestamp '2026-12-31 10:20:30', time '10:20:30',
      [1, 2], {'a': 1, 'b': 'x'}, 'nan'::double, true, null, 'ø'::varchar, '\\xAA'::blob`,
    LIMITS,
  );
  expect(rows[0]).toEqual([
    "9007199254740993",
    12.5,
    "123456789012345678.25",
    -0.05,
    "2026-12-31",
    "2026-12-31 10:20:30",
    "10:20:30",
    [1, 2],
    { a: 1, b: "x" },
    "NaN",
    true,
    null,
    "ø",
    "\\xaa",
  ]);
  expect(columns.map((c) => c.type).slice(0, 10)).toEqual(
    "number number number number date|date and time|time|list|record|number"
      .split("|")
      .flatMap((t) => (t.startsWith("number ") ? t.split(" ") : [t])),
  );
});
