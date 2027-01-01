// A database of several files: made, asked, changed, and following its files; a query kept in a file;
// an answer saved as one. On Node and inside workerd.

import { testHost } from "@statewalker/core.host.node/testing";
import { Move, ReadFile, WriteFile } from "@statewalker/system.files/api";
import { beforeAll, expect, test } from "vitest";
import {
  ChangeDatabase,
  ListTables,
  MakeDatabase,
  OpenSql,
  QuerySql,
  SaveAnswer,
  type TableInfo,
} from "../src/api.js";
import { start, uri, withEngine } from "./app.js";
import book from "./data/book.js";

const inHost = test.skipIf(testHost === "archive");
beforeAll(withEngine);

const MAYORS = '[{"city": "Oslo", "mayor": "Anne"}, {"city": "Paris", "mayor": "Emma"}]';
const JOINED = "select city, mayor, amount from cities join mayors using (city) order by city";
const db = uri("data/data.database.json");

async function shop() {
  const { app, write } = await start();
  await write("data/mayors.json", MAYORS);
  await app.run(WriteFile, { uri: uri("docs/book.xlsx"), base64: book });
  const files = [uri("data/cities.csv"), uri("data/mayors.json")];
  return { app, write, files, made: await app.run(MakeDatabase, { files }) };
}
const text = async (app: Awaited<ReturnType<typeof shop>>["app"], at = db) =>
  JSON.parse((await app.run(ReadFile, { uri: at })).text ?? "");

inHost("files and tabs in one database are joined, and follow their files", async () => {
  const { app, write, files, made } = await shop();
  expect(made).toEqual({ uri: db, tables: ["cities", "mayors"] });
  const ask = async (sql = JOINED) => (await app.run(QuerySql, { files: [db], sql })).rows;
  expect(await ask()).toEqual([
    ["Oslo", "Anne", 20],
    ["Paris", "Emma", null],
  ]);
  // an Excel file's tabs, one renamed, one left out
  const added = await app.run(ChangeDatabase, { database: db, add: [uri("docs/book.xlsx")] });
  expect(added.tables).toEqual(["cities", "mayors", "Cities 2", "Budget 2026"]);
  const changed = await app.run(ChangeDatabase, {
    database: db,
    rename: { "budget 2026": "budget" },
    remove: ["Cities 2"],
  });
  expect(changed.tables).toEqual(["cities", "mayors", "budget"]);
  expect(await ask("select count(*) > 0 from budget, mayors")).toEqual([[true]]);
  // a changed file changes the answer
  await write("data/mayors.json", '[{"city": "Oslo", "mayor": "Ida"}]');
  expect(await ask()).toEqual([["Oslo", "Ida", 20]]);
  // a moved file, and a moved folder, keep their tables
  await app.run(Move, { from: files[1] as string, to: uri("people/all mayors.json") });
  expect((await text(app)).tables.mayors).toEqual({ file: "notes/people/all mayors.json" });
  await app.run(Move, { from: uri("docs"), to: uri("papers") });
  expect((await text(app)).tables.budget).toEqual({
    file: "notes/papers/book.xlsx",
    tab: "Budget 2026",
  });
  expect(await ask()).toEqual([["Oslo", "Ida", 20]]);
  // one that is gone is a table that says so; the others are asked
  await write(
    "data/data.database.json",
    JSON.stringify({
      tables: {
        ...(await text(app)).tables,
        lost: { file: "notes/none.csv" },
        far: { file: "elsewhere/a.csv" },
      },
    }),
  );
  const { tables } = await app.run(ListTables, { files: [db] });
  expect(tables.map((t: TableInfo) => [t.name, t.problem])).toEqual([
    ["cities", undefined],
    ["mayors", undefined],
    ["budget", undefined],
    ["lost", "not-found"],
    ["far", "not-found"],
  ]);
  expect(await ask()).toEqual([["Oslo", "Ida", 20]]);
});

inHost("what a database refuses says why", async () => {
  const { app, write } = await shop();
  const change = (args: object) => app.run(ChangeDatabase, { database: db, ...args });
  await expect(change({ remove: ["none"] })).rejects.toMatchObject({ code: "no-table" });
  await expect(change({ rename: { cities: "Mayors" } })).rejects.toMatchObject({
    code: "name-taken",
  });
  await expect(change({ add: [uri("none.csv")] })).rejects.toMatchObject({ code: "not-found" });
  // two at once lose nothing of each other
  await Promise.all([
    change({ rename: { cities: "towns" } }),
    change({ rename: { mayors: "people" } }),
  ]);
  expect(Object.keys((await text(app)).tables)).toEqual(["towns", "people"]);
  // two made at once are two
  const two = await Promise.all(
    ["towns", "people"].map(() => app.run(MakeDatabase, { files: [uri("data/cities.csv")] })),
  );
  expect(new Set(two.map((made) => made.uri)).size).toBe(2);
  await write("bad.database.json", '{ "tables": { "a": 1 } }');
  const files = [uri("bad.database.json")];
  await expect(app.run(ListTables, { files })).rejects.toMatchObject({ code: "not-a-database" });
  await expect(app.run(QuerySql, { files: [db] })).rejects.toMatchObject({ code: "no-query" });
});

inHost("a query in a file asks the database of its folder", async () => {
  const { app, write } = await shop();
  await write("data/top.sql", `-- the mayors\n${JOINED};\n`);
  const files = [uri("data/top.sql")];
  expect((await app.run(QuerySql, { files })).rows.length).toBe(2);
  // without a database there, the data files beside it
  await write("old/towns.csv", "city\nRome\n");
  await write("old/config.json", "{}");
  await write("old/all.sql", "from towns");
  const beside = { files: [uri("old/all.sql")] };
  expect((await app.run(ListTables, beside)).tables.map((t: TableInfo) => t.name)).toEqual([
    "towns",
  ]);
  expect((await app.run(QuerySql, beside)).rows).toEqual([["Rome"]]);
  expect((await app.run(OpenSql, { file: beside.files[0] as string })).surfaceId).toMatch(/^sql-/);
});

inHost("an answer is saved as CSV and Parquet, and replaces only what it is told to", async () => {
  const { app } = await shop();
  for (const end of ["csv", "parquet"]) {
    const to = uri(`out/joined.${end}`);
    const { size } = await app.run(SaveAnswer, { files: [db], sql: JOINED, to });
    expect(size).toBeGreaterThan(10);
    const again = await app.run(QuerySql, { files: [to], sql: "from joined" });
    expect(again.rows).toEqual([
      ["Oslo", "Anne", 20],
      ["Paris", "Emma", null],
    ]);
    const other = { files: [db], sql: "select 1 as one", to };
    await expect(app.run(SaveAnswer, other)).rejects.toMatchObject({ code: "exists" });
    await app.run(SaveAnswer, { ...other, replace: true });
    expect((await app.run(QuerySql, { files: [to], sql: "from joined" })).rows).toEqual([[1]]);
  }
  await expect(
    app.run(SaveAnswer, { files: [db], sql: JOINED, to: uri("out/a.xlsx") }),
  ).rejects.toMatchObject({ code: "not-saved-so" });
});
