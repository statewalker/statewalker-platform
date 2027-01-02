// What a project's scripts keep: tables and blobs, through scripts and through the commands of
// people, inside workerd (statewalker/statewalker-root#1148).

import { testHost } from "@statewalker/core.host.node/testing";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import { expect, test } from "vitest";
import { ID } from "../src/api.js";
import { start } from "./app.js";

const inWorkerd = test.runIf(testHost === "workerd");

const NOTES = `import type { ScriptContext } from "@statewalker/fragment.scripts/api";
export default async (text: string, { sql }: ScriptContext) => {
  await sql("create table if not exists notes (id integer primary key, text, at blob)");
  await sql\`insert into notes (text, at) values (\${text}, \${new Uint8Array([1, 2])})\`;
  const rows = await sql<{ id: number; at: Uint8Array }>("select * from notes where text = ?", text);
  return { n: rows.length, bytes: [...rows[0]!.at] };
};
`;

inWorkerd(
  "a script keeps rows; a person reads them, and changes them by another command",
  async () => {
    const { app, make, on } = await start({ "add.ts": NOTES });
    expect(await make()).toEqual([]);
    expect(await on.runScript({ file: "add.ts", input: "milk" })).toMatchObject({
      state: "ok",
      answer: '{"n":1,"bytes":[1,2]}',
    });
    await on.runScript({ file: "add.ts", input: "tea" });
    expect(await on.listData({})).toEqual({
      tables: [{ name: "notes", columns: ["id", "text", "at"], rows: 2 }],
      blobs: [],
    });
    const sql = "select * from notes where text = ?";
    expect(await on.queryData({ sql, values: ["tea"] })).toEqual({
      columns: ["id", "text", "at"],
      rows: [{ id: 2, text: "tea", at: "<2 bytes>" }],
      more: 0,
    });
    await expect(on.queryData({ sql: "delete from notes" })).rejects.toMatchObject({
      code: "writes",
    });
    // an agent adds, and destroys nothing without a person's yes
    const agent = asAgent(await app.host.login("alice"), "assistant");
    const as = async (sql: string) => {
      const res = await app.host.fetch(
        new Request("http://local/api/runtime/run", {
          method: "POST",
          headers: { authorization: `Bearer ${agent}` },
          body: JSON.stringify({ name: app.runtime, args: [`${ID}/change-data`, { sql }] }),
        }),
      );
      return res.status;
    };
    expect(await as("create table more (n)")).toBe(200);
    expect(await as("delete from notes")).toBe(422);
    await on.changeData({ sql: "drop table more" });
    await on.changeData({ sql: "delete from notes where text = ?", values: ["tea"] });
    expect((await on.listData({})).tables[0]?.rows).toBe(1);

    await app.call("share", "carol", "viewer");
    expect(await app.runAs("carol", `${ID}/query-data`, { sql: "select 1 as n" })).toMatchObject({
      rows: [{ n: 1 }],
    });
    for (const [command, input] of [
      ["change-data", { sql: "delete from notes" }],
      ["delete-blob", { key: "a" }],
      ["erase-data", {}],
    ] as const)
      await expect(app.runAs("carol", `${ID}/${command}`, input)).rejects.toMatchObject({
        status: 403,
      });
  },
);

inWorkerd("statements given together are applied whole or not at all", async () => {
  const { make, on } = await start({
    "pay.ts": `export default async (_: unknown, { sql }: any) => {
  await sql("create table if not exists t (n integer check (n > 0))");
  const [, , rows] = await sql.batch([["insert into t values (?)", 1], "insert into t values (2)", "select n from t"]);
  try {
    await sql.batch(["insert into t values (3)", ["insert into t values (?)", -1]]);
  } catch (e) {
    return { rows, error: String(e), left: (await sql\`select count(*) as n from t\`)[0].n };
  }
};
`,
  });
  await make();
  const { answer } = await on.runScript({ file: "pay.ts" });
  expect(JSON.parse(answer ?? "null")).toMatchObject({
    rows: [{ n: 1 }, { n: 2 }],
    error: expect.stringMatching(/constraint/i),
    left: 2,
  });
  await expect(
    on.changeData({ sql: "insert into t values (4); insert into t values (-1)" }),
  ).rejects.toMatchObject({ code: "bad-sql", message: expect.stringMatching(/constraint/i) });
  expect((await on.listData({})).tables[0]?.rows).toBe(2);
});

inWorkerd("a query reads no more than it shows and counts, and none without end", async () => {
  const { app, on } = await start({ "a.ts": "export default () => 1;\n" });
  await on.changeData({
    sql: "create table t (n); insert into t with c(x) as (select 1 union all select x + 1 from c where x < 600) select x from c",
  });
  const some = await on.queryData({ sql: "select n from t" });
  expect(some).toMatchObject({ rows: { length: 500 }, more: 100 });
  // 216 million rows
  expect((await on.queryData({ sql: "select 1 from t a, t b, t c" })).more).toBe(100_000);
  expect(
    await on.queryData({ sql: "/* two */ with a as (select 2 as n) select n from a -- a;b" }),
  ).toEqual({ columns: ["n"], rows: [{ n: 2 }], more: 0 });
  expect(await on.queryData({ sql: "pragma table_info(t)" })).toMatchObject({
    rows: [{ name: "n" }],
  });
  await app.call("share", "carol", "viewer");
  await expect(
    app.runAs("carol", `${ID}/query-data`, {
      sql: "with c(x) as (select 1 union all select x + 1 from c) select count(*) from c",
    }),
  ).rejects.toMatchObject({ code: "bad-sql", message: expect.stringMatching(/recursive/) });
});

inWorkerd("tables that refer to each other are erased too", async () => {
  const { on } = await start({ "a.ts": "export default () => 1;\n" });
  await on.changeData({
    sql: `create table p (id integer primary key); create table c (p integer references p (id));
insert into p values (1); insert into c values (1);
create table x (id integer primary key, y integer references y (id)); create table y (id integer primary key, x integer references x (id));
insert into x values (1, null); insert into y values (1, 1); update x set y = 1;
create table gone (id); create trigger t after delete on x begin insert into gone values (old.id); end`,
  });
  expect((await on.listData({})).tables).toHaveLength(5);
  await on.eraseData({});
  expect(await on.listData({})).toEqual({ tables: [], blobs: [] });
  await on.changeData({ sql: "create table p (id)" });
  expect((await on.listData({})).tables).toEqual([{ name: "p", columns: ["id"], rows: 0 }]);
});

inWorkerd("a script reaches neither the runs nor the platform's own tables", async () => {
  const { make, on } = await start({
    "peek.ts": `export default async (name: string, { sql }: any) => {
  if (name) return await sql("select * from " + name);
  return (await sql("select name from sqlite_master where type = 'table'")).map((r: any) => r.name);
};
`,
  });
  await make();
  const { answer } = await on.runScript({ file: "peek.ts" });
  expect(answer).not.toMatch(/run|log/i);
  for (const name of ["kv", "_cf_KV", "fs_blobs_files"])
    expect(await on.runScript({ file: "peek.ts", input: name })).toMatchObject({
      state: "failed",
      error: {
        message: expect.stringContaining("the platform's own"),
        path: "peek.ts",
        line: 2,
      },
    });
  // the instance of the runs has no such table to show
  expect(await on.runScript({ file: "peek.ts", input: "runs" })).toMatchObject({
    error: { message: expect.stringContaining("no such table") },
  });
});

const BLOBS = `export default async (_: unknown, { blobs }: any) => {
  await blobs.put("a/one.txt", "one");
  await blobs.put("a/..", new Uint8Array([0, 255]));
  await blobs.put("b", new Response("two"));
  const refused = await blobs.put("c", { an: "object" }).catch((e: Error) => e.message);
  await blobs.delete("b");
  return {
    refused,
    list: (await blobs.list("a/")).map((b: any) => [b.key, b.size]),
    text: await (await blobs.get("a/one.txt")).text(),
    none: (await blobs.get("b")) === undefined,
    gone: await blobs.delete("b"),
  };
};
`;

inWorkerd("a script keeps blobs; a person reads and deletes them", async () => {
  const { make, on } = await start({ "blobs.ts": BLOBS });
  await make();
  const run = await on.runScript({ file: "blobs.ts" });
  expect(JSON.parse(run.answer ?? "null"), JSON.stringify(run)).toEqual({
    refused: expect.stringContaining("JSON.stringify"),
    list: [
      ["a/..", 2],
      ["a/one.txt", 3],
    ],
    text: "one",
    none: true,
    gone: false,
  });
  expect((await on.listData({})).blobs).toMatchObject([
    { key: "a/..", size: 2, at: expect.any(Number) },
    { key: "a/one.txt", size: 3 },
  ]);
  expect(await on.readBlob({ key: "a/.." })).toEqual({ name: "..", base64: "AP8=" });
  await on.deleteBlob({ key: "a/.." });
  await expect(on.readBlob({ key: "a/.." })).rejects.toMatchObject({ code: "no-blob" });
  await expect(on.deleteBlob({ key: "a/.." })).rejects.toMatchObject({ code: "no-blob" });
});

inWorkerd("the data is in the runtime's export and import; erased, it is gone", async () => {
  const { app, make, on } = await start({ "blobs.ts": BLOBS, "add.ts": NOTES });
  await make();
  await on.runScript({ file: "blobs.ts" });
  await on.runScript({ file: "add.ts", input: "milk" });
  await on.changeData({
    sql: "create index by_text on notes (text); create trigger t after insert on notes begin delete from notes where text = 'x'; end; create view v as select text from notes",
  });
  const kept = await on.listData({});
  const bundle = JSON.parse(JSON.stringify(await app.call("exportRuntime", { data: true })));
  const copy = `${app.runtime}-copy`;
  await app.host.api("runtime", copy, "importRuntime", { id: copy, owner: "alice", bundle });
  const there = (command: string, input: object = {}) =>
    app.host.api("runtime", copy, "run", `${ID}/${command}`, input) as Promise<
      Record<string, unknown>
    >;
  const { blobs, ...rest } = await there("list-data");
  expect(rest).toEqual({ tables: kept.tables });
  expect(blobs).toMatchObject(kept.blobs.map(({ key, size }) => ({ key, size })));
  expect(await there("query-data", { sql: "select text from v" })).toMatchObject({
    rows: [{ text: "milk" }],
  });
  await on.eraseData({});
  expect(await on.listData({})).toEqual({ tables: [], blobs: [] });
  // the runs stay, and a script starts anew
  expect((await on.listRuns({})).runs).toHaveLength(2);
  expect(await on.runScript({ file: "add.ts", input: "tea" })).toMatchObject({ state: "ok" });
});
