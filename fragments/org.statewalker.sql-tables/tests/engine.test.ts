// The page's worker and the server part give one answer: the same engine over the same files, a CSV
// file, a Parquet file and the tabs of an Excel file; and what each kind of value is as JSON.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeAll, expect, test, vi } from "vitest";
import { arrowStream, unlz4, unzstd } from "../src/engine/arrow.js";
import { Database, type Params, type TableFile } from "../src/engine/database.js";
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

test("JSON and Arrow files are tables, Arrow's compressed as pandas writes it too", async () => {
  const csv = await (await open(await file("small.csv"))).query(TOTAL, LIMITS);
  for (const name of ["small.arrows", "small.feather", "zstd.arrow"]) {
    const arrow = await open({ ...(await file(name)), tables: [{ name: "small" }] });
    expect((await arrow.query(TOTAL, LIMITS)).rows, name).toEqual(csv.rows);
  }
  const text = (name: string, content: string) => ({
    name,
    bytes: new TextEncoder().encode(content),
  });
  const json = await open(
    text("orders.json", '[{"id": 1, "lines": [{"sku": "a", "n": 2}]}, {"id": 2, "lines": []}]'),
    text(
      "log.jsonl",
      '{"at": "2026-01-02", "n": 1}\n{"at": "2026-01-03", "n": 2.5, "who": "Ada"}\n',
    ),
  );
  expect(json.tables.map((t) => [t.name, t.rows, t.columns.map((c) => c.type)])).toEqual([
    ["orders", 2, ["BIGINT", "STRUCT(sku VARCHAR, n BIGINT)[]"]],
    ["log", 2, ["DATE", "DOUBLE", "VARCHAR"]],
  ]);
  await expect(open(text("bad.arrow", "FEA1 of long ago"))).rejects.toMatchObject({
    code: "unreadable",
    message: expect.stringContaining("first version of Feather"),
  });
  await expect(open(text("cut.arrow", "ARROW1\0\0 and no more"))).rejects.toMatchObject({
    code: "unreadable",
  });
});

test("tables of several files, named as wanted; one that can't be read says why", async () => {
  const db = await open(
    { ...(await file("small.csv")), id: "a", tables: [{ name: "sales" }] },
    {
      ...(await file("book.xlsx")),
      id: "b",
      tables: [
        { name: "costs", sheet: "Budget 2026" },
        { name: "lost", sheet: "No such tab" },
      ],
    },
    { name: "gone.csv", tables: [{ name: "gone" }] },
    { name: "bad.parquet", bytes: new Uint8Array(20) },
  );
  expect(db.tables.map((t) => [t.name, t.file, !!t.problem])).toEqual([
    ["sales", "a", false],
    ["costs", "b", false],
    ["lost", "b", true],
    ["gone", undefined, true],
    ["bad", undefined, true],
  ]);
  const joined = await db.query("select count(*) from sales, (from costs limit 2)", LIMITS);
  expect(joined.rows).toEqual([[2000]]);
});

test("an answer as a file is read again as the same table", async () => {
  const db = await open(await file("small.csv"));
  const before = await db.query(TOTAL, LIMITS);
  for (const format of ["csv", "parquet"] as const) {
    const bytes = await db.save(`${TOTAL}; -- all`.replace(";", ""), format, {
      time: 20_000,
      size: 1e8,
    });
    const again = await open({ name: `small.${format}`, bytes });
    expect((await again.query("from small", LIMITS)).rows).toEqual(before.rows);
  }
  await expect(
    db.save("select 1) to 'answer.csv'; copy (select 2", "csv", { time: 1000, size: 1e8 }),
  ).rejects.toMatchObject({ code: "sql" });
  await expect(db.query("copy (select 1) to 'answer.csv'", LIMITS)).rejects.toMatchObject({
    code: "sql",
  });
});

test("one file under two names is two tables; one cut short leaves the others", async () => {
  const twice = [{ name: "one" }, { name: "two" }];
  for (const name of ["small.csv", "small.parquet", "small.feather"]) {
    const db = await open({ ...(await file(name)), tables: twice });
    expect(db.tables.map((t) => [t.name, t.rows, t.columns.length])).toEqual([
      ["one", 1000, 5],
      ["two", 1000, 5],
    ]);
  }
  const whole = await file("small.arrows");
  const cut = [
    { name: "half.arrows", bytes: whole.bytes.slice(0, whole.bytes.length / 2) },
    { name: "empty.arrow", bytes: new Uint8Array() },
    { name: "bare.arrow", bytes: new TextEncoder().encode("ARROW1\0\0") },
  ];
  const db = await open(await file("small.csv"), ...cut);
  expect(db.tables.map((t) => !!t.problem)).toEqual([false, true, true, true]);
  expect((await db.query("select count(*) from small", LIMITS)).rows).toEqual([[1000]]);
  for (const one of cut) await expect(open(one)).rejects.toMatchObject({ code: "unreadable" });
});

test("compressed columns take no more than there is room for", async () => {
  // 64 KB of zeros as LZ4: one zero, copied, 255 more for each byte of 0xff
  const plain = 65_536;
  const block = [0x1f, 0, 1, 0, ...Array(Math.floor((plain - 20) / 255)).fill(255)];
  block.push((plain - 20) % 255, 0);
  const frame = new Uint8Array(7 + 4 + block.length + 4);
  frame.set([0x04, 0x22, 0x4d, 0x18, 0x40, 0x70, 0]);
  new DataView(frame.buffer).setUint32(7, block.length, true);
  frame.set(block, 11);
  const out = await unlz4(frame, plain, async () => {});
  expect([out.length, out.every((b) => b === 0)]).toEqual([plain, true]);
  await expect(unlz4(frame, plain / 2, async () => {})).rejects.toThrow("broken");
  // a Zstandard frame that does not say how large it is, of one plain block: "abc"
  const said = new Uint8Array([0x28, 0xb5, 0x2f, 0xfd, 0, 0, 0x19, 0, 0, 97, 98, 99]);
  expect(new TextDecoder().decode(unzstd(said, 3))).toBe("abc");
  expect(() => unzstd(said, 2)).toThrow("broken");
  // room for some of the file's columns, not for all
  for (const name of ["small.feather", "zstd.arrow"]) {
    const { bytes } = await file(name);
    const room = (left: number) => ({ left, pause: async () => {} });
    await expect(arrowStream(bytes, room(10_000))).rejects.toThrow("too large");
    const stops = {
      left: 1e9,
      pause: () => Promise.reject(new Error("stopped")),
    };
    await expect(arrowStream(bytes, stops)).rejects.toThrow("stopped");
  }
});

test("an answer too large to save is ended while it is written", async () => {
  const db = await open(await file("small.csv"));
  const large = "select repeat('x', 1000) as a, range as b from range(1000000000)";
  const from = Date.now();
  await expect(db.save(large, "csv", { time: 20_000, size: 30e6 })).rejects.toMatchObject({
    code: "large",
  });
  expect(Date.now() - from).toBeLessThan(10_000);
  expect(db.broken).toBe(true);
});

test("what is no query is found behind comments, explain and its options", async () => {
  const db = await open(await file("small.parquet"));
  const copy = "copy (select 'evil' as city) to 'f0.parquet' (format parquet, use_tmp_file false)";
  for (const sql of [
    `explain /**/ (analyze) ${copy}`,
    `explain analyze (format json) ${copy}`,
    `explain (analyze) ${copy}`,
    `/* /* */ select 1 */ ${copy}`,
    `/* /* */ explain select 1 */ ${copy}`,
    `explain /* ( */ analyze ${copy}`,
  ])
    await expect(db.query(sql, LIMITS), sql).rejects.toMatchObject({ code: "sql" });
  expect((await db.query("select count(*) from small", LIMITS)).rows).toEqual([[1000]]);
  for (const sql of [
    "explain /* how */ select 1",
    "explain analyze select 1",
    "explain (format json) select 1",
    "(select 1) union (select 2) -- both",
    "pivot small on city using sum(amount)",
    "summarize small",
    "describe small",
    "show tables",
    "with a as (select 1 as x, 2 as x) from a;",
    "values (1, 2)",
    "table small",
  ])
    expect((await db.query(sql, LIMITS)).rows.length, sql).toBeGreaterThan(0);
});

test("values for the names of a query are bound, whatever they hold", async () => {
  const csv = "room,amount,year,day\nKitchen,10,2025,2025-01-02\nO'Hara $x,5,2026,2026-02-03\n";
  const db = await open({ name: "costs.csv", bytes: new TextEncoder().encode(csv) });
  const rows = async (sql: string, params: Params) => (await db.query(sql, LIMITS, params)).rows;
  const room = "select amount from costs where $room in ('All', room)";
  expect(await rows(room, { room: "O'Hara $x" })).toEqual([[5]]);
  expect(await rows(room, { room: "All", other: 1 })).toEqual([[10], [5]]);
  expect(await rows(room, { room: "' or true --" })).toEqual([]);
  expect(await rows("select amount from costs where year = $Year", { year: 2025 })).toEqual([[10]]);
  // as a text, which a page's address or an agent gives
  expect(await rows("select amount from costs where year = $year", { year: "2025" })).toEqual([
    [10],
  ]);
  expect(
    await rows("select amount from costs where day > $day::date", { day: "2025-06-01" }),
  ).toEqual([[5]]);
  const at = new Date("2025-06-01T10:20:30Z");
  expect(
    await rows("select $p1 || '', $p2, $p3 is null, $p4 + 1, $p5", {
      p1: 2026,
      p2: true,
      p3: null,
      p4: 1.5,
      p5: at,
    }),
  ).toEqual([["2026", true, true, 2.5, "2025-06-01 10:20:30"]]);
  expect(await rows("select 1", { room: "x" })).toEqual([[1]]);
  // a page of a long result
  const some = "select i from range(10) r(i) order by i limit 3 offset ($page - 1) * 3";
  expect(await rows(some, { page: 2 })).toEqual([[3], [4], [5]]);
  // words of SQL are names like others
  expect(await rows("select $from, $to, $Group", { from: "a", to: "b", group: 3 })).toEqual([
    ["a", "b", 3],
  ]);
  await expect(rows(room, { other: 1 })).rejects.toMatchObject({
    code: "sql",
    message: expect.stringContaining("room"),
  });
  await expect(rows("select * from costs\nwhere rom = $room", { room: "x" })).rejects.toMatchObject(
    {
      message: expect.stringContaining("LINE 2"),
    },
  );
  await expect(rows("delete from costs where room = $room", { room: "x" })).rejects.toMatchObject({
    message: expect.stringContaining("Only a query"),
  });
  // ended as any other, and the next one runs
  const endless =
    "with recursive r(n) as (select $n union all select n + 1 from r) select count(*) from r";
  await expect(db.query(endless, { rows: 1, time: 300 }, { n: 1 })).rejects.toMatchObject({
    code: "time",
  });
  expect(await rows(room, { room: "Kitchen" })).toEqual([[10]]);
});
