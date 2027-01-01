// The commands, which agents and MCP clients have: files asked in SQL as whoever asks may read them,
// on Node and inside workerd; each refusal.

import { testHost } from "@statewalker/core.host.node/testing";
import { Delete } from "@statewalker/system.files/api";
import { beforeAll, expect, test } from "vitest";
import { ListTables, MAX_ANSWER, QuerySql, StopQueries } from "../src/api.js";
import { start, uri, withEngine } from "./app.js";

const files = [uri("data/cities.csv")];
const ENDLESS =
  "with recursive r(n) as (select 1 union all select n + 1 from r) select count(*) from r";

// a fragment installed from its archive runs in a Worker of its own, which no host gives an engine
const inHost = test.skipIf(testHost === "archive");

beforeAll(withEngine);

inHost("values for a query's names", async () => {
  const { app } = await start();
  const sql = "select city from cities where country = $country and amount > $least";
  const params = { country: "Norway", least: 15 };
  expect((await app.run(QuerySql, { files, sql, params })).rows).toEqual([["Oslo"]]);
  await expect(
    app.run(QuerySql, { files, sql, params: { country: ["Norway"] } as never }),
  ).rejects.toThrow();
});

inHost("a file is a table: its columns, and an answer in SQL", async () => {
  const { app, write } = await start();
  expect(await app.run(ListTables, { files })).toEqual({
    tables: [
      {
        name: "cities",
        file: files[0],
        columns: [
          { name: "city", type: "VARCHAR" },
          { name: "country", type: "VARCHAR" },
          { name: "amount", type: "DOUBLE" },
        ],
        rows: 4,
      },
    ],
  });
  const total = "select city, sum(amount) as total from cities group by city order by city";
  expect(await app.run(QuerySql, { files, sql: total })).toEqual({
    columns: [
      { name: "city", type: "text" },
      { name: "total", type: "number" },
    ],
    rows: [
      ["Bergen", 15],
      ["Oslo", 20],
      ["Paris", null],
    ],
    more: false,
    took: expect.any(Number),
  });
  // the file as it is now
  await write("data/cities.csv", "city,amount\nRome,1\n");
  expect((await app.run(QuerySql, { files, sql: total })).rows).toEqual([["Rome", 1]]);
  // two files in one query, one of them named as the other
  await write("old/cities.csv", "city,mayor\nRome,Anna\n");
  const both = [...files, uri("old/cities.csv")];
  const joined = 'select amount, mayor from cities join "cities 2" using (city)';
  expect((await app.run(QuerySql, { files: both, sql: joined })).rows).toEqual([[1, "Anna"]]);
});

inHost("no more rows are answered than asked for, nor more than an answer holds", async () => {
  const { app } = await start();
  const first = await app.run(QuerySql, { files, sql: "from range(1000)" });
  expect([first.rows.length, first.more]).toEqual([100, true]);
  const three = await app.run(QuerySql, { files, sql: "from range(3)", rows: 3 });
  expect([three.rows, three.more]).toEqual([[[0], [1], [2]], false]);
  const long = "select repeat('a', 10000) from range(1000)";
  const wide = await app.run(QuerySql, { files, sql: long, rows: 1000 });
  expect(wide.more).toBe(true);
  expect(JSON.stringify(wide.rows).length).toBeLessThanOrEqual(MAX_ANSWER);
});

inHost("what is refused says why", async () => {
  const { app, write } = await start();
  const refused = (args: object, error: object) =>
    expect(app.run(QuerySql, { files, sql: "select 1", ...args })).rejects.toMatchObject(error);
  await refused({ files: [uri("none.csv")] }, { code: "not-found", data: { file: "none.csv" } });
  await write("plan.md", "# Plan");
  await refused({ files: [uri("plan.md")] }, { code: "not-a-table", data: { file: "plan.md" } });
  await write("old.xls", "x");
  await refused({ files: [uri("old.xls")] }, { code: "old-excel" });
  await write("bad.xlsx", "x");
  await refused({ files: [uri("bad.xlsx")] }, { code: "unreadable" });
  await refused({ sql: "select none from cities" }, { code: "sql" });
  // no other file, no address, nothing written, and no way to open them again
  for (const sql of [
    "from read_csv('/etc/passwd')",
    "from 'https://example.org/a.csv'",
    "copy cities to 'out.csv'",
    "set enable_external_access = true",
    // nor the tables, which the next question finds as the file has them
    "drop table cities",
    "commit; update cities set amount = 0",
    "commit",
    "explain analyze copy cities to 'f0.csv'",
    "explain /**/ (analyze) copy cities to 'f0.csv'",
    "/* a query */ copy cities to 'f0.csv'",
    "update cities set amount = 0",
  ])
    await refused({ sql }, { code: "sql" });
  // the engine goes on
  expect((await app.run(QuerySql, { files, sql: "select sum(amount) from cities" })).rows).toEqual([
    [35],
  ]);
  await app.run(Delete, { uri: files[0] as string, confirm: false });
  await refused({}, { code: "not-found" });
});

inHost("many questions at a time, on one file and on several, are each answered", async () => {
  const { app, write } = await start();
  const names = Array.from({ length: 7 }, (_, i) => uri(`data/n${i}.csv`));
  await Promise.all(names.map((_, i) => write(`data/n${i}.csv`, `n\n${i}\n`)));
  const asked = [...names, ...names, ...names].map((name) =>
    app.run(QuerySql, { files: [name], sql: `select n from ${/n\d/.exec(name)?.[0]}` }),
  );
  const numbers = [0, 1, 2, 3, 4, 5, 6];
  expect((await Promise.all(asked)).map((a) => a.rows[0]?.[0])).toEqual([
    ...numbers,
    ...numbers,
    ...numbers,
  ]);
});

inHost("a query is ended by its limit, and by who asked it alone", async () => {
  const { app } = await start();
  await expect(app.run(QuerySql, { files, sql: ENDLESS, seconds: 1 })).rejects.toMatchObject({
    code: "no-time",
    data: { seconds: 1 },
  });
  const endless = app.run(QuerySql, { files, sql: ENDLESS, seconds: 60 });
  const ended = expect(endless).rejects.toMatchObject({ code: "stopped" });
  await expect.poll(async () => (await app.run(StopQueries)).stopped, { timeout: 10_000 }).toBe(1);
  await ended;
  expect(await app.run(StopQueries)).toEqual({ stopped: 0 });
});

test("a stranger reads no file through it", async () => {
  const { app } = await start();
  await expect(app.runAs("mallory", QuerySql, { files, sql: "from cities" })).rejects.toThrow();
  await expect(app.runAs("mallory", ListTables, { files })).rejects.toThrow();
});

test.runIf(testHost === "archive")(
  "installed while the application runs, it has no engine",
  async () => {
    const { app } = await start();
    await expect(app.run(QuerySql, { files, sql: "select 1" })).rejects.toMatchObject({
      code: "no-engine",
    });
  },
);
