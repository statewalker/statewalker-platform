// Where the rows go beside Parquet (statewalker/statewalker-root#1273): texts that read well in git, and
// a SQL database of the project, here SQLite in place of one over HTTP.

import { DatabaseSync } from "node:sqlite";
import { defineFragment, provide } from "@statewalker/core.sdk";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import { type ProjectDatabase, ProjectDatabases } from "@statewalker/fragment.scripts/api";
import { Delete, Move, ReadFile, StatFile } from "@statewalker/system.files/api";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { Run } from "../src/api.js";
import { LIMITS } from "../src/fill.js";
import { BILLS, D, model, N, reset, start, withEngine } from "./app.js";

beforeAll(withEngine);

const shop = { db: new DatabaseSync(":memory:"), down: "", sent: [] as string[][] };
beforeEach(() => {
  reset();
  Object.assign(LIMITS, { listedMs: 0 });
  Object.assign(shop, { db: new DatabaseSync(":memory:"), down: "", sent: [] });
});

const database: ProjectDatabase = {
  dialect: "sqlite",
  async transaction(statements) {
    if (shop.down) throw new Error(shop.down);
    shop.sent.push(statements.map((s) => s.sql.join("?")));
    shop.db.exec("begin");
    try {
      const all = statements.map(({ sql, values }) =>
        shop.db.prepare(sql.join("?")).all(...(values as string[])),
      );
      shop.db.exec("commit");
      return all as Record<string, unknown>[][];
    } catch (e) {
      shop.db.exec("rollback");
      throw e;
    }
  },
};
const databases = defineFragment({
  id: "org.statewalker.extractions.tests",
  contributes: [
    provide(ProjectDatabases, {
      level: "workspace",
      create: () => ({
        of: async (_, name) => (name === "shop" ? database : { refused: "not connected" }),
      }),
    }),
  ],
});
const begin = (definition: object = BILLS) => start(definition, undefined, { more: [databases] });
type App = Awaited<ReturnType<typeof begin>>;
const textOf = async ({ app }: App, name: string) =>
  ((await app.run(ReadFile, { uri: `${N}/bills/${name}` })) as { text: string }).text;
const there = ({ app }: App, name: string) =>
  app.run(StatFile, { uri: `${N}/bills/${name}` }).then((s) => s.exists);
const rows = (sql: string) =>
  shop.db
    .prepare(sql)
    .all()
    .map((r) => Object.values(r));

test("tables saved as CSV and JSON lines: a line a row, in the order of the files, and no model asked", async () => {
  const its = await begin();
  await its.fill();
  const asked = model.asked.length;
  // a name that a person gave a table stays with it
  const names = JSON.parse(await textOf(its, "bills.database.json"));
  const { bills, ...others } = names.tables;
  await its.write(
    "bills/bills.database.json",
    JSON.stringify({ tables: { mine: bills, ...others } }),
  );
  await its.define({ ...BILLS, save: "csv" });
  expect((await its.fill()).error).toBeUndefined();
  expect(await textOf(its, "bills.csv")).toBe(
    "supplier,total,issued,paid,note,_file,_row\nAcme,90071992547409.93,2026-02-03,true,,notes/in/a.md,0\nBolt,20.00,,,,notes/in/b.md,0\n",
  );
  expect(await there(its, "bills.parquet")).toBe(false);
  expect(await its.sql("select supplier, paid from mine order by 1")).toEqual([
    ["Acme", true],
    ["Bolt", null],
  ]);
  await its.define({ ...BILLS, save: "jsonl" });
  await its.fill();
  const before = (await textOf(its, "lines.jsonl")).split("\n");
  expect(before[0]).toBe('{"item":"nails","amount":3.50,"_file":"notes/in/a.md","_row":0}');
  expect(await its.sql("select count(*) from lines")).toEqual([[3]]);
  expect(await there(its, "bills.csv")).toBe(false);
  expect(model.asked).toHaveLength(asked);
  // a changed document changes its own lines alone
  await its.write("in/b.md", "supplier: Bolt\n\n- glue 21\n- tape 2\n");
  await its.fill();
  const after = (await textOf(its, "lines.jsonl")).split("\n");
  expect(after.slice(0, 2)).toEqual(before.slice(0, 2));
  expect(after.slice(2, 4).map((l) => JSON.parse(l).item)).toEqual(["glue", "tape"]);
  // a table with no row holds up no query of the others
  await its.write("in/a.md", "supplier: Acme\n");
  await its.write("in/b.md", "supplier: Bolt\n");
  await its.fill();
  expect(await textOf(its, "lines.jsonl")).toBe("");
  expect(await its.sql("select supplier from mine order by 1")).toEqual([["Acme"], ["Bolt"]]);
}, 60_000);

test("a text of somebody else is neither written over nor removed", async () => {
  const its = await begin();
  await its.fill();
  // an export with the table's columns, and a table of their own
  await its.write("bills/mine.csv", "supplier,_file\nAcme,notes/in/a.md\n");
  await its.write("bills/lines.csv", "item,price\nnails,1\n");
  await its.define({ ...BILLS, save: "csv" });
  await expect(its.c.run({ definition: D })).rejects.toMatchObject({ code: "in-the-way" });
  await its.app.run(Delete, { uri: `${N}/bills/lines.csv`, confirm: false });
  await its.fill();
  await its.define(BILLS);
  await its.fill();
  expect(await there(its, "lines.csv")).toBe(false);
  expect(await there(its, "mine.csv")).toBe(true);
});

test("an agent's run into a database asks a person first, and is refused when nobody is there", async () => {
  const { app, define, ended } = await begin({ ...BILLS, to: "shop" });
  const token = asAgent(await app.host.login("alice"), "assistant");
  const run = async () => {
    const res = await app.host.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: app.runtime, args: [Run.id, { definition: D }] }),
      }),
    );
    return res.json() as Promise<{ value?: { job: string }; error?: { code: string } }>;
  };
  expect((await run()).error?.code).toBe("nobody-to-ask");
  expect(shop.sent).toEqual([]);
  // the files beside the definition are made here, again at any time
  await define(BILLS);
  expect((await ended((await run()).value?.job as string)).error).toBeUndefined();
}, 60_000);

test("a database gets the rows, one transaction for each changed file", async () => {
  const its = await begin({ ...BILLS, to: "shop" });
  expect((await its.fill()).error).toBeUndefined();
  expect(rows("select supplier, total, issued, paid, _file from bills order by 1")).toEqual([
    ["Acme", Number("90071992547409.93"), "2026-02-03", 1, "notes/in/a.md"],
    ["Bolt", 20, null, null, "notes/in/b.md"],
  ]);
  expect(rows("select item, amount, _row from lines order by _file, _row")).toEqual([
    ["nails", 3.5, 0],
    ["rope", 12, 1],
    ["glue", 20, 0],
  ]);
  expect((await its.c.status({ definition: D })).to).toBe("shop");
  // the same again writes nothing
  const writes = () => shop.sent.filter((t) => t.some((s) => s.startsWith('delete from "bills"')));
  expect(writes()).toHaveLength(2);
  await its.fill();
  expect(writes()).toHaveLength(2);
  // a changed file, and one that is gone
  await its.write("in/b.md", "supplier: Bolt\ntotal: 21\n");
  await its.app.run(Delete, { uri: `${N}/in/a.md`, confirm: false });
  await its.fill();
  expect(writes()).toHaveLength(4);
  expect(rows("select supplier, total from bills")).toEqual([["Bolt", 21]]);
  expect(rows("select count(*) from lines")).toEqual([[0]]);
  // another column makes the table anew, and a table that is not named any more goes
  const asked = model.asked.length;
  const fields = BILLS.tables.bills.fields.filter((f) => f.name !== "note");
  await its.define({ ...BILLS, to: "shop", tables: { bills: { fields } } });
  await its.fill();
  expect(model.asked).toHaveLength(asked);
  expect(rows("select * from bills")).toEqual([["Bolt", 21, null, null, "notes/in/b.md", 0]]);
  expect(() => rows("select * from lines")).toThrow("no such table");
});

test("a database out of reach: the answers and the files stay, and the next run sends what is missing", async () => {
  const its = await begin({ ...BILLS, to: "shop" });
  shop.down = 'The source "shop": no answer';
  const sent = await its.fill();
  expect(JSON.stringify(sent.error)).toContain("no answer");
  expect(await its.sql("select count(*) from bills")).toEqual([[2]]);
  expect((await its.c.status({ definition: D })).unsent).toContain("no answer");
  const asked = model.asked.length;
  shop.down = "";
  await its.fill();
  expect(model.asked).toHaveLength(asked);
  expect(rows("select count(*) from bills")).toEqual([[2]]);
  expect((await its.c.status({ definition: D })).unsent).toBeUndefined();
  // one that was replaced by an empty one gets all of it again
  shop.db = new DatabaseSync(":memory:");
  await its.fill();
  expect(rows("select count(*) from bills")).toEqual([[2]]);
}, 30_000);

test("a file that a member of the project may not read stays out of its database", async () => {
  const { app, write, c } = await begin();
  await app.call("share", "bob", "editor");
  // the tables lie in the same hidden folder, so there they may have it
  await app.call("setRules", [{ path: `${N}/deep`, user: "bob", mode: "hidden" }]);
  await write("deep/in/a.md", "supplier: Secret\n");
  const definition = `${N}/deep/bills.extraction.json`;
  const files = ["notes/deep/in"];
  await write("deep/bills.extraction.json", JSON.stringify({ ...BILLS, files }));
  expect(await c.status({ definition })).toMatchObject({ files: 1, leftOut: [] });
  await write("deep/bills.extraction.json", JSON.stringify({ ...BILLS, files, to: "shop" }));
  expect(await c.status({ definition })).toMatchObject({
    files: 0,
    leftOut: ["notes/deep/in/a.md"],
  });
});

test("a definition that is moved takes its tables over", async () => {
  const its = await begin({ ...BILLS, to: "shop" });
  await its.fill();
  const moved = `${N}/invoices.extraction.json`;
  await its.app.run(Move, { from: D, to: moved });
  expect((await its.ended((await its.c.run({ definition: moved })).job)).error).toBeUndefined();
  expect(rows("select count(*) from bills")).toEqual([[2]]);
  expect(rows("select distinct definition from _extraction_tables")).toEqual([
    ["notes/invoices.extraction.json"],
  ]);
  // that of another server may be there, where it can't be seen from here
  shop.db.exec(
    "update _extraction_tables set definition = 'notes/gone.extraction.json', home = 'x'",
  );
  expect(
    JSON.stringify((await its.ended((await its.c.run({ definition: moved })).job)).error),
  ).toContain("is filled by notes/gone.extraction.json");
  expect(rows("select count(*) from bills")).toEqual([[2]]);
}, 30_000);

test("a table of somebody else, or of another definition, is never touched", async () => {
  const its = await begin({ ...BILLS, to: "shop" });
  shop.db.exec("create table bills (id integer); insert into bills values (7)");
  expect(JSON.stringify((await its.fill()).error)).toContain("was not made from a definition");
  expect(rows("select * from bills")).toEqual([[7]]);
  shop.db.exec("drop table bills");
  await its.fill();
  await its.write("other.extraction.json", JSON.stringify({ ...BILLS, to: "shop" }));
  const other = await its.ended(
    (await its.c.run({ definition: `${N}/other.extraction.json` })).job,
  );
  expect(JSON.stringify(other.error)).toContain("is filled by notes/bills.extraction.json");
  expect(rows("select count(*) from bills")).toEqual([[2]]);
  await its.define({ ...BILLS, to: "nowhere" });
  await expect(its.c.run({ definition: D })).rejects.toMatchObject({ code: "no-database" });
}, 30_000);
