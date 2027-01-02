// What agents have, on Node and inside workerd: they find what can be asked, one held to some files
// asks those alone, and what a query answered is drawn with the query.

import { testHost } from "@statewalker/core.host.node/testing";
import { asAgent, withinFiles } from "@statewalker/core.sdk/access/tokens";
import { Rename } from "@statewalker/system.files/api";
import { beforeAll, expect, test } from "vitest";
import { ListDatabases, ListTables, MakeDatabase, QuerySql, SaveAnswer } from "../src/api.js";
import { EXAMPLES, GUIDE } from "../src/guide.js";
import { start, uri, withEngine } from "./app.js";

const inHost = test.skipIf(testHost === "archive");
beforeAll(withEngine);

const SALES = "city,amount,day\nOslo,2,2026-01-05\nOslo,3,2026-02-01\nRome,10,2026-02-03\n";

test("the databases with their tables, and the data files in none", async () => {
  const { app, write } = await start();
  await write("data/sales.csv", SALES);
  await write("other/log.jsonl", '{"a":1}\n');
  await write("other/settings.json", "{}");
  await write("other/a b.csv", "a\n1\n");
  await write(".hidden/x.csv", "a\n1\n");
  const shop = await app.run(MakeDatabase, { files: [uri("data/sales.csv")], name: "Shop" });
  await write("other/bad.database.json", "no JSON");
  const all = await app.run(ListDatabases, {});
  expect(all).toEqual({
    databases: [
      { uri: shop.uri, tables: [{ name: "sales", file: uri("data/sales.csv") }] },
      { uri: uri("other/bad.database.json"), tables: [], problem: expect.any(String) },
    ],
    files: [uri("data/cities.csv"), uri("other/a b.csv"), uri("other/log.jsonl")],
    more: false,
  });
  expect(await app.run(ListDatabases, { under: uri("data/") })).toMatchObject({
    databases: [{ uri: shop.uri }],
    files: [uri("data/cities.csv")],
  });
  // a folder whose name only begins so is another
  expect((await app.run(ListDatabases, { under: uri("dat") })).files).toEqual([]);
  // a path that is no URI is refused, not taken for everywhere
  // biome-ignore lint/suspicious/noExplicitAny: what an agent may write
  await expect(app.run(ListDatabases, { under: "notes/data" } as any)).rejects.toThrow();
  await expect(app.runAs("mallory", ListDatabases, {})).rejects.toThrow();
});

inHost(
  "an agent held to some files asks those alone",
  async () => {
    const { app, write } = await start();
    await write("data/sales.csv", SALES);
    await write("secret/pay.csv", "name,pay\nAnn,1\n");
    const files = [uri("data/sales.csv"), uri("secret/pay.csv")];
    const both = (await app.run(MakeDatabase, { files, name: "All", folder: uri("data") })).uri;
    await write("secret/all.sql", "from pay");
    await write("data/all.sql", "from sales");
    const token = withinFiles(asAgent(await app.host.login("alice"), "assistant"), ["notes/data"]);
    const run = async (command: { id: string }, args: object) => {
      const res = await app.host.fetch(
        new Request("http://local/api/runtime/run", {
          method: "POST",
          headers: { authorization: `Bearer ${token}` },
          body: JSON.stringify({ name: app.runtime, args: [command.id, args] }),
        }),
      );
      // biome-ignore lint/suspicious/noExplicitAny: an answer is any JSON
      return (await res.json()) as any;
    };
    expect((await run(ListDatabases, {})).value).toMatchObject({
      databases: [
        {
          uri: both,
          // the name is in the database's file, where the hidden file is isn't told
          tables: [
            { name: "sales", file: files[0] },
            { name: "pay", file: null },
          ],
        },
      ],
      files: [uri("data/cities.csv")],
    });
    expect((await run(QuerySql, { files: [files[0]], sql: "from sales" })).value.rows).toHaveLength(
      3,
    );
    for (const args of [
      { files: [files[1]], sql: "from pay" },
      { files, sql: "from pay" },
      { files: [uri("secret/all.sql")] },
    ])
      expect((await run(QuerySql, args)).value, JSON.stringify(args)).toBeUndefined();
    // a database it may read, with a table of a file it may not: the member's own rows stay unseen,
    // also when the member has just asked the same
    const asked = { files: [both], sql: "from pay" };
    expect((await app.run(QuerySql, asked)).rows).toEqual([["Ann", 1]]);
    expect((await run(QuerySql, asked)).value).toBeUndefined();
    const { tables } = (await run(ListTables, { files: [both] })).value;
    expect(tables.map((t: { name: string; problem?: string }) => [t.name, t.problem])).toEqual([
      ["sales", undefined],
      ["pay", "not-found"],
    ]);
    // a .sql file beside them asks the same database
    expect((await run(QuerySql, { files: [uri("data/all.sql")] })).value).toMatchObject({
      rows: [
        ["Oslo", 2, "2026-01-05"],
        ["Oslo", 3, "2026-02-01"],
        ["Rome", 10, "2026-02-03"],
      ],
      sql: "from sales",
    });
    // nor is an answer written elsewhere
    const kept = { files: [files[0]], sql: "from sales", to: uri("secret/out.csv") };
    expect((await run(SaveAnswer, kept)).value).toBeUndefined();
    // nor over a file that is there, when nobody can say yes
    const over = { ...kept, to: uri("data/cities.csv"), replace: true };
    expect((await run(SaveAnswer, over)).error.code).toBe("nobody-to-ask");
    // a file that it moves keeps its table
    const moved = uri("data/2026.csv");
    await run(Rename, { uri: files[0], name: "2026.csv" });
    const { databases } = (await run(ListDatabases, {})).value;
    expect(databases[0].tables[0]).toEqual({ name: "sales", file: moved });
  },
  60_000,
);

inHost("the guide's queries run as they are written", async () => {
  const { app, write } = await start();
  await write("data/sales.csv", SALES);
  for (const sql of EXAMPLES) {
    expect(GUIDE).toContain(sql);
    const { rows } = await app.run(QuerySql, { files: [uri("data/sales.csv")], sql });
    expect(rows.length, sql).toBeGreaterThan(0);
  }
});
