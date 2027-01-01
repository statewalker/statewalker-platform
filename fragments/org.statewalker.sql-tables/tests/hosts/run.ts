// DuckDB in a Durable Object on each host of the platform:
//
//   node tests/hosts/run.ts workerd|cellb|bun|browser
//
// The same files and the same questions on each: CSV, Parquet and the tabs of an Excel file are
// tables, joined in one query; several make a database, with JSON and Arrow, and an answer is saved; what is outside them is refused; a query without end is ended by its
// limit and by its owner, and the runtime answers others meanwhile; a restart loses nothing.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { HOSTS, type Host, runOnHost } from "@statewalker/devkit.app.node/hosts";
import {
  ListTables,
  MakeDatabase,
  QuerySql,
  SaveAnswer,
  type SqlAnswer,
  StopQueries,
  type TableInfo,
} from "@statewalker/fragment.sql-tables/api";
import { StatFile, WriteFile } from "@statewalker/system.files/api";
import { app } from "./build.ts";
import { RT, sqlApp } from "./catalog.ts";

const host = process.argv[2] as Host;
if (!HOSTS.includes(host) || host === "node" || host === "cloudflare")
  throw new Error(`Unknown host "${host}"`);

const SITE = "resource://w/data";
const uri = (name: string) => `${SITE}/${name}`;
const bytesOf = (name: string) => readFile(new URL(`../data/${name}`, import.meta.url));
const ENDLESS =
  "with recursive r(n) as (select 1 union all select n + 1 from r) select count(*) from r";

await runOnHost(app, host, async (run) => {
  const say = (text: string) => console.log(`   ${text}`);
  console.log(`\nSQL on ${host}`);
  await run.api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: sqlApp.id,
    mounts: ["w"],
  });
  const command = <T>(c: { id: string }, args: object = {}) =>
    run.api("runtime", RT, "run", c.id, args) as Promise<T>;
  const ask = (files: string[], sql: string, more: object = {}) =>
    command<SqlAnswer>(QuerySql, { files: files.map(uri), sql, ...more });
  for (const name of ["small.csv", "small.parquet", "small.feather", "cabin.xlsx", "book.xlsx"])
    await command(WriteFile, { uri: uri(name), base64: (await bytesOf(name)).toString("base64") });
  const timed = async <T>(what: string, act: () => Promise<T>): Promise<T> => {
    const from = Date.now();
    const answer = await act();
    say(`${what}: ${Date.now() - from} ms`);
    return answer;
  };

  const TOTAL =
    "select city, round(sum(amount), 2) as total from small group by city order by city limit 3";
  const csv = await timed("the first query, a CSV file", () => ask(["small.csv"], TOTAL));
  assert.deepEqual(csv.columns, [
    { name: "city", type: "text" },
    { name: "total", type: "number" },
  ]);
  assert.equal(csv.rows.length, 3);
  await timed("the next on the same file", () => ask(["small.csv"], TOTAL));
  const parquet = await timed("a Parquet file", () => ask(["small.parquet"], TOTAL));
  assert.deepEqual(parquet.rows, csv.rows);
  const { tables } = await timed("an Excel file", () =>
    command<{ tables: TableInfo[] }>(ListTables, { files: [uri("cabin.xlsx")] }),
  );
  assert.deepEqual(
    tables.map(({ name, range }) => [name, range]),
    [
      ["Budget", "A3:B8"],
      ["Suppliers", tables[1]?.range],
    ],
  );
  const joined = await ask(
    ["small.csv", "book.xlsx"],
    'select country, count(*) from small join "Cities" using (city) group by country order by country',
  );
  assert.ok(joined.rows.length > 1, JSON.stringify(joined));
  say("a CSV file joined with a tab");
  // a database of an Arrow file, a JSON file and tabs, and an answer of it saved and asked again
  const mayors = '[{"city": "city1", "mayor": "Anne"}]';
  await command(WriteFile, { uri: uri("mayors.json"), text: mayors });
  const files = ["small.feather", "mayors.json", "book.xlsx"].map(uri);
  const made = await command<{ uri: string; tables: string[] }>(MakeDatabase, { files });
  assert.deepEqual(made.tables, ["small", "mayors", "Cities", "Budget 2026"]);
  const mayor =
    'select mayor, country, count(*) as n from small join mayors using (city) join "Cities" using (city) group by all';
  const to = uri("mayors.parquet");
  await timed("an answer of three files saved as Parquet", () =>
    command(SaveAnswer, { files: [made.uri], sql: mayor, to }),
  );
  const saved = await ask(["mayors.parquet"], "from mayors");
  assert.deepEqual(saved.rows, (await ask(["data.database.json"], mayor)).rows);
  assert.equal(saved.rows[0]?.[0], "Anne");

  for (const sql of [
    "from 'https://example.org/a.csv'",
    "from read_text('*')",
    "from read_csv('/etc/passwd')",
    "copy small to 'out.csv'",
    "set enable_external_access = true",
    "load json",
    "attach 'other.db'",
  ])
    await assert.rejects(ask(["small.csv"], sql), /disabled|locked|Cannot|Only a query/i, sql);
  say("outside addresses and files, writing and unlocking refused");

  await assert.rejects(ask(["small.csv"], ENDLESS, { seconds: 1 }), /more than 1 s/);
  const endless = ask(["small.csv"], ENDLESS, { seconds: 60 });
  const ended = assert.rejects(endless, /stopped/);
  await new Promise((r) => setTimeout(r, 500));
  let slowest = 0;
  for (let i = 0; i < 5; i++) {
    const from = Date.now();
    await command(StatFile, { uri: uri("small.csv") });
    slowest = Math.max(slowest, Date.now() - from);
  }
  say(`another command while a query runs: ${slowest} ms at the most`);
  assert.ok(slowest < 2000);
  assert.deepEqual(await command(StopQueries), { stopped: 1 });
  await ended;
  assert.deepEqual((await ask(["small.csv"], TOTAL)).rows, csv.rows);
  await run.restart();
  assert.deepEqual((await ask(["small.csv"], TOTAL)).rows, csv.rows);
  say("ended by its limit and by its owner; asked again, and after a restart");
});
console.log("\nOK");
process.exit(0);
