// The grid of a definition on a test application (app.ts): the rows by file with the words behind them,
// the columns changed in the definition's file, a value's place in its document, and the exports.

import { fromBase64 } from "@statewalker/core.sdk";
import { QuerySql } from "@statewalker/fragment.sql-tables/api";
import { EditFile, ReadFile, WriteFile } from "@statewalker/system.files/api";
import { beforeAll, beforeEach, expect, test } from "vitest";
import type { Definition, Field } from "../src/api.js";
import { LIMITS } from "../src/fill.js";
import { BILLS, D, model, N, reset, start, withEngine } from "./app.js";

beforeAll(withEngine);
beforeEach(() => {
  reset();
  Object.assign(LIMITS, { listedMs: 0 });
});

test("a table is shown by file: values, their words, what is missing and what was not read", async () => {
  const { c, fill, write, define } = await start({
    ...BILLS,
    tables: {
      ...BILLS.tables,
      bills: {
        fields: [
          ...BILLS.tables.bills.fields,
          { name: "code", type: "integer" },
          { name: "sent", type: "date", required: true },
        ],
      },
    },
  });
  await write("in/b.md", "# Bill\n\nsupplier: Bolt\ntotal: 20\ncode: many\n\n- glue 20\n");
  const before = await c.grid({ definition: D });
  expect(before).toMatchObject({ table: "bills", count: 2, write: true, chosen: BILLS.files });
  expect(before.files[0]).toMatchObject({
    uri: `${N}/in/a.md`,
    path: "notes/in/a.md",
    state: "waiting",
    rows: [],
    open: { supplier: "waiting", sent: "waiting" },
  });
  expect(model.asked).toEqual([]);
  await fill();
  const { files } = await c.grid({ definition: D });
  expect(files[0]?.rows).toEqual([
    {
      supplier: "Acme",
      total: "90071992547409.93",
      issued: "2026-02-03",
      paid: true,
      note: null,
      code: null,
      sent: null,
    },
  ]);
  expect(files[0]?.open).toEqual({});
  expect(files[0]?.evidence).toContainEqual({
    row: 0,
    field: "supplier",
    quote: "supplier: Acme",
  });
  expect(files[0]?.problems.map((p) => p.field)).toEqual(["sent"]);
  expect(files[1]?.problems.map((p) => p.field).sort()).toEqual(["code", "sent"]);
  const lines = await c.grid({ definition: D, table: "lines" });
  expect(lines.files.map((f) => f.rows.map((r) => r.item))).toEqual([["nails", "rope"], ["glue"]]);
  expect(lines.files[0]?.evidence).toContainEqual({ row: 1, field: "amount", quote: "- rope 12" });

  // a changed file keeps its rows, and says so; a new column is open, and the others stay
  await write("in/a.md", "supplier: Acme & Co\ntotal: 1\n");
  const old = (await c.grid({ definition: D })).files[0];
  expect(old).toMatchObject({ state: "waiting", old: true, rows: [{ supplier: "Acme" }] });
  await c.changeColumn({ definition: D, table: "bills", put: { name: "extra", type: "text" } });
  const more = (await c.grid({ definition: D })).files[1];
  expect(more).toMatchObject({ rows: [{ supplier: "Bolt" }], open: { extra: "waiting" } });

  await define({ ...BILLS, files: ["nowhere"] });
  expect(await c.grid({ definition: D })).toMatchObject({ count: 0, files: [] });
  await expect(c.grid({ definition: D, table: "other" })).rejects.toMatchObject({
    code: "no-table",
  });
}, 60_000);

test("a file that no search matches, one of another kind and one without text are told apart", async () => {
  const { c, fill, write } = await start({
    ...BILLS,
    only: "a bill",
    find: { fields: ["note", "lines"], patterns: ["rope"], sample: 0 },
  });
  await write("in/c.md", "A letter.\n");
  await write("in/d.png", "no picture");
  model.kinds = (page) => !page.includes("A letter");
  await fill();
  const { files } = await c.grid({ definition: D });
  expect(files.map((f) => [f.path.slice(9), f.state])).toEqual([
    ["a.md", "done"],
    ["b.md", "not opened"],
    ["c.md", "other kind"],
    ["d.png", "no text"],
  ]);
  expect(files[1]).toMatchObject({ rows: [{ supplier: "Bolt" }], open: { note: "not opened" } });
  expect(files[2]).toMatchObject({ rows: [], open: {} });
}, 60_000);

test("a column is added, reworded, moved and removed in the file, and only what changed is asked", async () => {
  const { app, c, fill } = await start();
  await fill();
  const definition = async () =>
    JSON.parse((await app.run(ReadFile, { uri: D })).text as string) as Definition;
  const change = (args: { column?: string; put?: Field; at?: number; confirm?: boolean }) =>
    c.changeColumn({ definition: D, table: "bills", ...args });
  const names = async () => (await definition()).tables.bills?.fields.map((f) => f.name);

  await change({ column: "note", at: 0 });
  expect(await names()).toEqual(["note", "supplier", "total", "issued", "paid"]);
  expect(await c.status({ definition: D })).toMatchObject({ files: 0 });
  // two at once: both are kept
  await Promise.all([
    change({ put: { name: "city", type: "text", description: "Where it is from" } }),
    change({ column: "note", put: { name: "note", type: "text", description: "A remark" } }),
  ]);
  expect(await names()).toEqual(["note", "supplier", "total", "issued", "paid", "city"]);
  expect((await definition()).title).toBe("Bills");
  expect(await c.status({ definition: D })).toMatchObject({ files: 2, tokens: 1000 });
  await change({ column: "city", confirm: false });
  expect(await names()).toEqual(["note", "supplier", "total", "issued", "paid"]);

  // what would be no definition is not written
  await expect(change({ put: { name: "no name", type: "text" } })).rejects.toMatchObject({
    code: "no-change",
    message: expect.stringContaining('"no name" is no name'),
  });
  await expect(change({ put: { name: "x", type: "number" as never } })).rejects.toMatchObject({
    code: "no-change",
  });
  await expect(change({ column: "gone", at: 0 })).rejects.toMatchObject({ code: "no-column" });
  // nobody can be asked here whether to remove it
  await expect(change({ column: "note" })).rejects.toMatchObject({ code: "nobody-to-ask" });
  expect(await names()).toEqual(["note", "supplier", "total", "issued", "paid"]);
}, 60_000);

test("a value is found in its document: the section, and the words to mark", async () => {
  const { c, write } = await start();
  await write("in/long.md", "# One\n\nNothing.\n\n## Price\n\nIt is **90** euros.\n");
  await c.status({ definition: D });
  const uri = `${N}/in/long.md`;
  const { place } = await c.locate({ uri, quote: "It is **90** euros." });
  expect(place).toMatchObject({ section: "p1", startLine: 1, found: { flags: "iu" } });
  expect("It is 90 euros").toMatch(new RegExp(place?.found?.pattern ?? "^$", "iu"));
  expect(await c.locate({ uri, quote: "It is 91 euros." })).toEqual({});
}, 60_000);

test("the tables are exported as they are filled: one as CSV, all as Excel", async () => {
  const { app, c, fill, write } = await start();
  await write("in/b.md", 'supplier: =HYPERLINK("x"), and "Co"\ntotal: -20\n');
  // no number in a column of texts
  await write("in/c.md", "supplier: 007\n");
  await fill();
  const csv = await c.export({ definition: D, as: "csv" });
  expect(csv.name).toBe("bills-bills.csv");
  expect(new TextDecoder("utf-8", { ignoreBOM: true }).decode(fromBase64(csv.base64))).toBe(
    [
      "\ufeffsupplier,total,issued,paid,note,_file,_row",
      "Acme,90071992547409.93,2026-02-03,true,,notes/in/a.md,0",
      `"'=HYPERLINK(""x""), and ""Co""",-20.00,,,,notes/in/b.md,0`,
      "007,,,,,notes/in/c.md,0",
      "",
    ].join("\r\n"),
  );
  const excel = await c.export({ definition: D, as: "xlsx" });
  expect(excel.name).toBe("bills.xlsx");
  const uri = `${N}/out.xlsx`;
  await app.run(WriteFile, { uri, base64: excel.base64 });
  const sql = async (query: string) => (await app.run(QuerySql, { files: [uri], sql: query })).rows;
  const names = (await app.run(QuerySql, { files: [uri], sql: "show tables" })).rows.flat();
  expect(names).toHaveLength(3);
  const bills = names.find((n: unknown) => String(n).includes("bills")) as string;
  expect(await sql(`select supplier, total::varchar, issued::varchar from "${bills}"`)).toEqual([
    ["Acme", "90071992547409.93", "2026-02-03"],
    ['=HYPERLINK("x"), and "Co"', "-20.00", null],
    ["007", null, null],
  ]);
  await expect(c.export({ definition: D, as: "csv", table: "x" })).rejects.toMatchObject({
    code: "no-table",
  });
}, 60_000);

test("a column changed while another edits the same definition: both changes stay", async () => {
  const { app, c } = await start({ ...BILLS, title: "Title 0" });
  for (let i = 0; i < 8; i++) {
    const put: Field = { name: `more_${i}`, type: "text" };
    const column = c.changeColumn({ definition: D, table: "bills", put });
    await new Promise((later) => setTimeout(later, i * 2));
    const edits = [{ old: `Title ${i}`, new: `Title ${i + 1}` }];
    await Promise.all([column, app.run(EditFile, { uri: D, edits })]);
    const { text } = await app.run(ReadFile, { uri: D });
    expect(text).toContain(`Title ${i + 1}`);
    expect(text).toContain(`more_${i}`);
  }
}, 60_000);
