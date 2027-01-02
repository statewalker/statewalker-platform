// The tables of a definition on a test application (app.ts): what a run reads and writes, what a second
// one asks, who may see what, and what happens when the model or the host fails.

import { Subscriber } from "@statewalker/core.host/testing";
import { plainUri } from "@statewalker/core.sdk";
import { registerFilesBackend } from "@statewalker/core.sdk/files";
import { OpenSql } from "@statewalker/fragment.sql-tables/api";
import { MODEL_SETTINGS } from "@statewalker/system.agents/api";
import {
  Delete,
  Duplicate,
  FileActionsFor,
  Mount,
  Move,
  OpenResource,
  ReadFile,
  StatFile,
  WriteFile,
} from "@statewalker/system.files/api";
import { CancelJob, GetJob } from "@statewalker/system.jobs/api";
import { dialogsView, ShowWorkbench } from "@statewalker/system.workbench/api";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { beforeAll, beforeEach, expect, test, vi } from "vitest";
import * as api from "../src/api.js";
import { LIMITS } from "../src/fill.js";
import { sharedName, tableOf } from "../src/new.js";
import { BILLS, D, model, N, reset, start, withEngine } from "./app.js";

beforeAll(withEngine);
beforeEach(() => {
  reset();
  Object.assign(LIMITS, { listedMs: 0 });
});
const [BILL, LINES] = [BILLS.tables.bills, BILLS.tables.lines];
/** The fields that each request asked for, by table. */
const fieldsAsked = () =>
  model.asked.map(({ schema }) =>
    Object.fromEntries(
      Object.entries(schema.properties as Record<string, { properties?: object }>).map(
        ([table, { properties }]) => [table, properties ? Object.keys(properties) : "each"],
      ),
    ),
  );

test("a run fills typed tables, told before what it reads, and SQL finds them by name", async () => {
  const { c, fill, sql } = await start();
  const before = await c.status({ definition: D });
  expect(before).toMatchObject({ states: { waiting: 2 }, files: 2, tokens: 1000, leftOut: [] });
  expect(model.asked).toEqual([]);
  expect((await fill()).error).toBeUndefined();
  expect(model.asked).toHaveLength(2);
  expect(model.asked[0]?.options).toMatchObject({ use: "fast", for: api.ID, caller: "alice" });
  // all the digits of a large amount; a column that is empty keeps its type
  expect(await sql("select column_name, column_type from (describe bills)")).toEqual([
    ["supplier", "VARCHAR"],
    ["total", "DECIMAL(18,2)"],
    ["issued", "DATE"],
    ["paid", "BOOLEAN"],
    ["note", "VARCHAR"],
    ["_file", "VARCHAR"],
    ["_row", "BIGINT"],
  ]);
  expect(
    await sql("select supplier, total::varchar, issued::varchar, paid, note from bills order by 1"),
  ).toEqual([
    ["Acme", "90071992547409.93", "2026-02-03", true, null],
    ["Bolt", "20.00", null, null, null],
  ]);
  expect(
    await sql(
      "select supplier, item, amount::varchar, l._row from bills b join lines l using (_file) order by 1, 4",
    ),
  ).toEqual([
    ["Acme", "nails", "3.50", 0],
    ["Acme", "rope", "12.00", 1],
    ["Bolt", "glue", "20.00", 0],
  ]);
  expect(
    await sql(
      `select "table", _file, field, quote, section, checked from _evidence where field = 'supplier' order by 2`,
    ),
  ).toEqual([
    ["bills", "notes/in/a.md", "supplier", "supplier: Acme", null, "quote"],
    ["bills", "notes/in/b.md", "supplier", "supplier: Bolt", null, "quote"],
  ]);
  expect(
    await sql(
      "select _file, state, problem, model, tokens, read_at is not null from _files order by 1",
    ),
  ).toEqual([
    ["notes/in/a.md", "done", null, "small-1", 110, true],
    ["notes/in/b.md", "done", null, "small-1", 110, true],
  ]);
  expect(await c.status({ definition: D })).toMatchObject({ states: { done: 2 }, files: 0 });
}, 60_000);

test("tables with no row keep their columns and types, and a list is JSON", async () => {
  const fields = [
    { name: "when", type: "datetime" },
    { name: "count", type: "integer" },
    { name: "tags", type: "text", list: true },
    { name: "kind", type: "choice", options: ["a", "b"] },
    { name: "rate", type: "decimal", digits: 4 },
  ];
  const { fill, sql } = await start(
    { files: ["notes/in"], tables: { things: { each: "a thing", fields } } },
    { "in/a.md": "Nothing of it.\n" },
  );
  await fill();
  expect(await sql("select column_name, column_type from (describe things)")).toEqual([
    ["when", "TIMESTAMP"],
    ["count", "BIGINT"],
    ["tags", "JSON"],
    ["kind", "VARCHAR"],
    ["rate", "DECIMAL(18,4)"],
    ["_file", "VARCHAR"],
    ["_row", "BIGINT"],
  ]);
  expect(await sql("select count(*) from things")).toEqual([[0]]);
  expect(await sql("select count(*) from _evidence")).toEqual([[0]]);
}, 60_000);

test("nothing is asked twice: the same again, other order, title; a copy and a new name", async () => {
  const { app, fill, define, write, sql } = await start();
  await fill();
  const stamp = async () =>
    (await app.run(StatFile, { uri: `${N}/bills/bills.parquet` })).lastModified;
  const first = await stamp();
  model.asked = [];
  await new Promise((r) => setTimeout(r, 20));
  await fill();
  expect(await stamp()).toBe(first);
  const turned = { ...BILLS.tables, bills: { fields: [...BILL.fields].reverse() } };
  await define({ ...BILLS, title: "Others", larger: true, tables: turned });
  await fill();
  expect(await sql("select column_name from (describe bills) limit 1")).toEqual([["note"]]);
  await app.run(Move, { from: `${N}/in/a.md`, to: `${N}/in/renamed.md` });
  const { text = "" } = await app.run(ReadFile, { uri: `${N}/in/b.md` });
  await write("in/copy.md", text);
  await fill();
  expect(model.asked).toEqual([]);
  expect(await sql("select _file, supplier from bills order by 1")).toEqual([
    ["notes/in/b.md", "Bolt"],
    ["notes/in/copy.md", "Bolt"],
    ["notes/in/renamed.md", "Acme"],
  ]);
}, 60_000);

test("only what changed is asked: a text, a field, a table with rows of its own, about", async () => {
  const { app, c, fill, define, write, sql } = await start();
  await fill();
  const again = async () => {
    model.asked = [];
    await fill();
    return fieldsAsked();
  };
  const ALL = { bills: BILL.fields.map((f) => f.name), lines: "each" };
  await write("in/b.md", "supplier: Bolt\ntotal: 21\n");
  expect(await again()).toEqual([ALL]);
  expect(await sql("select total::varchar from bills where supplier = 'Bolt'")).toEqual([
    ["21.00"],
  ]);
  expect(await sql("select count(*) from lines")).toEqual([[2]]);
  // a field reworded, one added
  const [supplier, ...others] = BILL.fields;
  const bills = {
    fields: [
      { ...supplier, description: "Who sends it" },
      ...others,
      { name: "tax", type: "decimal" },
    ],
  };
  await define({ ...BILLS, tables: { ...BILLS.tables, bills } });
  expect(await c.status({ definition: D })).toMatchObject({ files: 2, states: { waiting: 2 } });
  expect(await again()).toEqual([{ bills: ["supplier", "tax"] }, { bills: ["supplier", "tax"] }]);
  // the other fields keep their answers
  expect(await sql("select supplier, total::varchar from bills order by 1")).toEqual([
    ["Acme", "90071992547409.93"],
    ["Bolt", "21.00"],
  ]);
  const [item, amount] = LINES.fields;
  const lines = { ...LINES, fields: [item, { ...amount, description: "Before tax" }] };
  await define({ ...BILLS, tables: { bills, lines } });
  expect(await again()).toEqual([{ lines: "each" }, { lines: "each" }]);
  await define({ ...BILLS, about: "In euros", tables: { bills, lines } });
  expect(await again()).toHaveLength(2);
  // a file that is gone takes its rows along; a table that is named no more, its file
  await app.run(Delete, { uri: `${N}/in/a.md`, confirm: false });
  await define({ ...BILLS, about: "In euros", tables: { bills } });
  expect(await again()).toEqual([]);
  expect(await sql("select _file from bills")).toEqual([["notes/in/b.md"]]);
  expect(await sql("select _file from _files")).toEqual([["notes/in/b.md"]]);
  expect((await app.run(StatFile, { uri: `${N}/bills/lines.parquet` })).exists).toBe(false);
  await expect(sql("select * from lines")).rejects.toThrow();
  // what nobody uses is dropped: the file that comes back is read again
  await write("in/a.md", "supplier: Acme\n");
  expect(await again()).toHaveLength(1);
}, 120_000);

test("the larger model is asked only where the definition says so", async () => {
  const { fill, sql, define } = await start();
  await fill();
  expect(new Set(model.asked.map((a) => a.options?.use))).toEqual(new Set(["fast"]));
  await define({ ...BILLS, larger: true, about: "Anew" });
  model.asked = [];
  await fill();
  expect(
    model.asked.map((a) => a.options?.use).filter((u) => u === "strong").length,
  ).toBeGreaterThan(0);
  expect(await sql("select model from _files where _file = 'notes/in/a.md'")).toEqual([
    ["small-1, large-1"],
  ]);
}, 60_000);

test("a file without text, and one the model fails on, are told, and hold up nothing", async () => {
  const { c, app, fill, sql } = await start();
  await app.run(WriteFile, { uri: `${N}/in/photo.bin`, base64: btoa("\0\x01\x02") });
  model.refused = "Bolt";
  expect((await fill()).status).toBe("complete");
  expect(await sql("select _file, state from _files order by 1")).toEqual([
    ["notes/in/a.md", "done"],
    ["notes/in/b.md", "failed"],
    ["notes/in/photo.bin", "no text"],
  ]);
  expect(await sql("select supplier from bills")).toEqual([["Acme"]]);
  const { incomplete } = await c.status({ definition: D });
  expect(incomplete.map(({ uri, state }) => [uri, state])).toEqual([
    [`${N}/in/b.md`, "failed"],
    [`${N}/in/photo.bin`, "no text"],
  ]);
  expect(incomplete[0]?.problem).toContain("400: the text is refused");
  // the next run asks for it again, and for nothing else
  reset();
  await fill();
  expect(model.asked).toHaveLength(1);
  expect(await sql("select count(*) from bills")).toEqual([[2]]);
  model.asked = [];
  await fill();
  expect(model.asked).toEqual([]);
}, 60_000);

test("a model that answers nothing stops the job with why; what was read is in the tables", async () => {
  const { c, write, fill, sql } = await start();
  await fill();
  await write("in/new.md", "supplier: New\n");
  model.broken = "The month's tokens are used up";
  const { status, error } = await fill();
  expect(status).toBe("errored");
  expect(error).toContain("used up");
  expect(await sql("select _file, state from _files order by 1")).toEqual([
    ["notes/in/a.md", "done"],
    ["notes/in/b.md", "done"],
    ["notes/in/new.md", "waiting"],
  ]);
  model.ready = false;
  await expect(c.run({ definition: D })).rejects.toThrow("No model");
}, 120_000);

test("a job goes on after the runtime slept, can be stopped, and is the only one", async () => {
  const files = Object.fromEntries(
    Array.from({ length: 9 }, (_, i) => [`in/${i}.md`, `supplier: S${i}\n`]),
  );
  const { app, c, ended, sql } = await start(BILLS, files);
  let open = () => {};
  const shut = () => {
    model.gate = new Promise((r) => {
      open = r;
    });
  };
  shut();
  const { job } = await c.run({ definition: D });
  await expect(c.run({ definition: D })).rejects.toThrow("already");
  open();
  await vi.waitFor(() => expect(model.asked.length).toBeGreaterThan(3));
  app.sleep();
  expect((await ended(job)).error).toBeUndefined();
  expect(await sql("select count(*) from bills")).toEqual([[9]]);
  await app.run(WriteFile, { uri: `${N}/in/late.md`, text: "supplier: Late\n" });
  shut();
  const next = await c.run({ definition: D });
  await app.run(CancelJob, { job: next.job });
  open();
  expect((await ended(next.job)).status).toBe("cancelled");
  expect((await app.run(GetJob, { job: next.job })).error).toBeUndefined();
}, 60_000);

test("what some readers of the results may not open is left out and told; a hidden file is not", async () => {
  const { app, c, ended, sql } = await start();
  await app.call("share", "bob", "editor");
  await app.call("setRules", [{ path: `${N}/in/a.md`, user: "bob", mode: "hidden" }]);
  expect(await c.status({ definition: D })).toMatchObject({ files: 1, leftOut: ["notes/in/a.md"] });
  const { job, leftOut } = await c.run({ definition: D });
  expect(leftOut).toBe(1);
  expect((await ended(job)).error).toBeUndefined();
  expect(await sql("select _file from _files")).toEqual([["notes/in/b.md"]]);
  // bob is not told of what is hidden from them
  const his = await app.runAs("bob", api.Status, { definition: D });
  expect(JSON.stringify(his)).not.toContain("a.md");
  await app.call("share", "eve", "viewer");
  await expect(app.runAs("eve", api.Run, { definition: D })).rejects.toThrow();
}, 60_000);

test("its own tables are never read, and a person's file is never written over", async () => {
  const { app, c, fill, sql, define, write } = await start({ ...BILLS, files: ["notes"] });
  await fill();
  const files = await sql("select _file from _files order by 1");
  expect(files).toEqual([
    ["notes/in/a.md"],
    ["notes/in/b.md"],
    ["notes/in/old/c.md"],
    ["notes/other.md"],
  ]);
  // another name given in the database stays
  const at = `${N}/bills/bills.database.json`;
  const named = JSON.parse((await app.run(ReadFile, { uri: at })).text ?? "");
  const { bills, ...rest } = named.tables;
  await app.run(WriteFile, { uri: at, text: JSON.stringify({ tables: { ...rest, mine: bills } }) });
  await fill();
  expect(await sql("select count(*) from mine")).toEqual([[4]]);
  await write("bills/extra.parquet", "mine");
  await define({
    ...BILLS,
    tables: { ...BILLS.tables, extra: { fields: [{ name: "supplier", type: "text" }] } },
  });
  await expect(c.run({ definition: D })).rejects.toThrow("extra.parquet");
}, 60_000);

test("try answers the rows of a few files and keeps nothing", async () => {
  const { app, c } = await start();
  const { files, tokens } = await c.try({ definition: D, files: [`${N}/in/b.md`] });
  expect(files.map((f) => plainUri(f.uri))).toEqual([plainUri(`${N}/in/b.md`)]);
  expect(files[0]?.tables).toEqual({
    bills: [{ supplier: "Bolt", total: "20.00", issued: null, paid: null, note: null }],
    lines: [{ item: "glue", amount: "20.00" }],
  });
  expect(files[0]?.evidence[0]).toMatchObject({ field: "supplier", quote: "supplier: Bolt" });
  expect(tokens).toBe(110);
  expect(await c.status({ definition: D })).toMatchObject({ states: { waiting: 2 } });
  expect((await app.run(StatFile, { uri: `${N}/bills` })).exists).toBe(false);
}, 60_000);

test("a definition that can't be used says where and why", async () => {
  const { c, define } = await start();
  await expect(c.run({ definition: `${N}/none.extraction.json` })).rejects.toThrow("no ");
  await define({ files: ["../x"], tables: { t: { fields: [{ name: "a b", type: "text" }] } } });
  await expect(c.status({ definition: D })).rejects.toMatchObject({
    code: "not-a-definition",
    data: { problems: [{ at: "/files/0" }, { at: "/tables/t/fields/0/name" }] },
  });
  // the folder its own tables go to, where nothing is read
  await define({ ...BILLS, files: ["notes/in", "notes/bills/**"] });
  await expect(c.run({ definition: D })).rejects.toMatchObject({
    data: { problems: [{ at: "/files/1", message: expect.stringContaining("another name") }] },
  });
  await define({ ...BILLS, files: ["notes/none/**"] });
  await expect(c.run({ definition: D })).rejects.toMatchObject({ code: "nothing" });
}, 60_000);

test("the menu of a definition offers to fill it, and tells the cost first", async () => {
  const { app, c } = await start();
  const offered = async (uri: string, as: string) =>
    (await app.runAs(as, FileActionsFor, { uris: [uri] })).actions.map(
      (a: { command: string }) => a.command,
    );
  expect(await offered(D, "alice")).toContain(api.Ask.id);
  expect(await offered(`${N}/in/a.md`, "alice")).not.toContain(api.Ask.id);
  await app.call("share", "eve", "viewer");
  expect(await offered(D, "eve")).not.toContain(api.Ask.id);

  await app.run(ShowWorkbench);
  const tab = new Subscriber("alice", await app.connect("alice"));
  const dialogs = dialogsView("alice");
  const choose = async (choice: string) => {
    const answer = c.ask({ definition: D });
    await tab.until(() => tab.model(dialogs)?.dialog);
    const { id, message } = tab.model(dialogs).dialog;
    await tab.act(dialogs, "answer", { id, choice });
    return { message, answer: await answer };
  };
  const { message, answer } = await choose("cancel");
  expect(message).toContain("read: 2, at most about 1,000 tokens");
  expect(answer).toEqual({ cancelled: true });
  expect(model.asked).toEqual([]);
  expect((await choose("ok")).answer.job).toBeTruthy();
  // told that it begins, then that it is done and what stayed empty (statewalker-platform#1168)
  type Told = { message: string }[] | undefined;
  const done = () =>
    (tab.model(dialogs)?.notifications as Told)?.find((n) => n.message.includes("are filled"));
  await tab.until(() => done());
  expect(done()?.message).toBe(
    "The tables of Bills are filled: 5 rows from 2 files. Nothing was found for: note.",
  );
  // the definition stands for its tables
  const { surfaceId } = await app.run(OpenSql, { file: D });
  expect(decodeURIComponent(surfaceId)).toContain("bills/bills.database.json");
}, 60_000);

test("a copy of a table, and one with another name, stay; a table that is named no more goes", async () => {
  const { app, c, fill, define } = await start();
  await fill();
  const at = (name: string) => `${N}/bills/${name}.parquet`;
  const there = async (name: string) => (await app.run(StatFile, { uri: at(name) })).exists;
  await app.run(Duplicate, { uri: at("bills") });
  await app.run(Duplicate, { uri: at("lines") });
  await app.run(Move, { from: at("lines copy"), to: at("january") });
  await define({ ...BILLS, tables: { bills: BILL } });
  expect((await fill()).status).toBe("complete");
  expect(await Promise.all(["bills copy", "january", "lines"].map(there))).toEqual([
    true,
    true,
    false,
  ]);
  // nor is it written over, when a table takes its name
  await define({ ...BILLS, tables: { bills: BILL, january: LINES } });
  await expect(c.run({ definition: D })).rejects.toThrow("january.parquet");
}, 60_000);

test("a project out of reach keeps its rows and its answers, and a run refuses", async () => {
  const far = { away: false };
  registerFilesBackend("far", () => {
    const files = new MemFilesApi({ initialFiles: { "/far.md": "# Bill\n\nsupplier: Far\n" } });
    const list = files.list.bind(files);
    files.list = (...args) => {
      if (far.away) throw new Error("The folder is not open");
      return list(...args);
    };
    return files;
  });
  const both = { ...BILLS, files: ["notes/in/**", "disk/**"], tables: { bills: BILL } };
  const { app, c, fill, sql, define, ended } = await start(both);
  await app.run(Mount, { name: "disk", backend: "far" });
  await fill();
  const suppliers = () => sql("select supplier from bills order by 1");
  const before = await suppliers();
  expect(before).toContainEqual(["Far"]);
  far.away = true;
  expect((await c.status({ definition: D })).unreachable).toEqual(["disk"]);
  await expect(c.run({ definition: D })).rejects.toThrow("disk");
  // away while the job works
  far.away = false;
  let open = () => {};
  await define({ ...both, about: "Once more." });
  model.gate = new Promise((r) => {
    open = r;
  });
  const { job } = await c.run({ definition: D });
  far.away = true;
  open();
  await new Promise((r) => setTimeout(r, 1000));
  expect(await suppliers()).toEqual(before);
  // it goes on once the project is back
  far.away = false;
  expect((await ended(job)).status).toBe("complete");
  expect(await suppliers()).toEqual(before);
  expect(await c.status({ definition: D })).toMatchObject({ files: 0, states: { done: 4 } });
  // another project's files need it not
  far.away = true;
  await define({ ...both, files: ["notes/in/**"] });
  expect((await ended((await c.run({ definition: D })).job)).status).toBe("complete");
}, 90_000);

test("a file that changes while it is read gives no answer to another with its old words", async () => {
  Object.assign(LIMITS, { listedMs: 30_000 });
  const bill = (name: string) => `# Bill\n\nsupplier: ${name}\n`;
  const files = Object.fromEntries(
    [1, 2, 3, 4, 5, 6, 7, 7].map((n, i) => [`in/${i + 1}.md`, bill(`S${n}`)]),
  );
  const { c, write, ended, fill, sql } = await start({ ...BILLS, tables: { bills: BILL } }, files);
  let open = () => {};
  model.gate = new Promise((r) => {
    open = r;
  });
  const { job } = await c.run({ definition: D });
  await vi.waitFor(async () => expect((await c.status({ definition: D })).job).toBe(job));
  await new Promise((r) => setTimeout(r, 300));
  await write("in/8.md", bill("NEW"));
  // the chain has read it, and the job's list of files is the one of before
  await c.status({ definition: D });
  open();
  expect((await ended(job)).status).toBe("complete");
  await fill();
  expect(
    await sql(
      "select _file, supplier from bills where _file in ('notes/in/7.md', 'notes/in/8.md') order by 1",
    ),
  ).toEqual([
    ["notes/in/7.md", "S7"],
    ["notes/in/8.md", "NEW"],
  ]);
}, 60_000);

test("what stops the filling is told before it is asked for: no model, no file", async () => {
  const { app, c, define } = await start();
  model.ready = false;
  const tab = new Subscriber("alice", await app.connect("alice"));
  const view = (await app.run(OpenResource, { uri: D })).surfaceId;
  expect(await c.ask.settle({ definition: D })).toMatchObject({ error: { code: "no-model" } });
  await tab.until(() => tab.model(view)?.usable);
  // told once, with the button that leads to the settings of the model
  expect(tab.model(view).missing).toEqual({
    why: "No model is chosen",
    choose: "Choose a model",
  });
  await tab.act(view, "fill", {});
  expect(tab.model(view).status).toBe("");
  await tab.act(view, "choose", {});
  await tab.until(() => tab.model("settings")?.at);
  expect(tab.model("settings").at.group).toBe(MODEL_SETTINGS);
  await tab.act(view, "folder", {});
  await tab.until(() => tab.model(view)?.status === "There are no tables yet.");
  // what was said goes with the definition it was said of
  await define({ ...BILLS, files: ["in/*", "b.md"] });
  await tab.until(() => tab.model(view)?.files?.includes("No file matches in/*, b.md."));
  await tab.until(() => tab.model(view).status === "");
  expect(await c.ask.settle({ definition: D })).toMatchObject({
    error: { code: "no-files", message: expect.stringContaining("project's name") },
  });
  await define({ files: ["notes/in"] });
  await tab.until(() => tab.model(view)?.files === '"tables" is missing');
  await tab.until(() => tab.model(view)?.usable === false);
}, 60_000);

test("a file that is changed is not read any more, and the open view says so", async () => {
  const { app, fill, write } = await start();
  const tab = new Subscriber("alice", await app.connect("alice"));
  const view = (await app.run(OpenResource, { uri: D })).surfaceId;
  await fill();
  await tab.until(() => tab.model(view)?.files === "Files · read: 2");
  await write("in/b.md", "# Bill\n\nsupplier: Bolt\ntotal: 21\n");
  await tab.until(() => tab.model(view)?.files === "Files · read: 1 · not read yet: 1");
  // one that the definition leaves out changes nothing
  await write("in/old/c.md", "supplier: Old\ntotal: 2\n");
}, 60_000);

test("a new table is called by what its files have in common, in letters of a query", () => {
  const called = (...paths: string[]) => sharedName(paths);
  expect(called("notes/offers")).toBe("offers");
  expect(called("notes/offers/a.md")).toBe("a");
  expect(called("notes/offers/a.md", "notes/offers/b.pdf")).toBe("offers");
  expect(called("notes/a.md", "notes/b.md")).toBe("");
  expect(called("notes/offers/a.md", "notes/b.md")).toBe("");
  expect(called()).toBe("");
  expect(["offers table", "Tableau été", "новая таблица"].map(tableOf)).toEqual([
    "offers_table",
    "tableau_ete",
    "rows",
  ]);
});

test("a table is begun from files and what is wanted of them, with a model or without", async () => {
  const { app, c } = await start();
  const tab = new Subscriber("alice", await app.connect("alice"));
  const dialogs = dialogsView("alice");
  const making = async (values: object, files = [`${N}/in`]) => {
    const made = c.new({ files });
    await tab.until(() => tab.model(dialogs)?.dialog);
    const { id, inputs } = tab.model(dialogs).dialog;
    await tab.act(dialogs, "answer", { id, choice: "ok", values });
    return { inputs, made };
  };
  const text = async (uri = "") =>
    JSON.parse((await app.run(ReadFile, { uri })).text ?? "") as Record<string, unknown>;
  model.ready = false;
  const first = await making({ wish: "who offers, total", name: "Offers", files: "notes/in" });
  expect(first.inputs[0].value).toBe("notes/in");
  expect(first.inputs[2].value).toBe("in table");
  const { definition } = await first.made;
  expect(plainUri(definition ?? "")).toBe(plainUri(`${N}/Offers.extraction.json`));
  expect(await text(definition)).toEqual({
    title: "Offers",
    files: ["notes/in"],
    tables: {
      offers: {
        fields: [
          { name: "who_offers", type: "text", description: "who offers" },
          { name: "total", type: "text", description: "total" },
        ],
      },
    },
  });
  expect(await c.status({ definition: definition ?? "" })).toMatchObject({ files: 3 });
  // the model describes them; the name is taken, and "in" is the folder that is read
  model.ready = true;
  const tables = { bills: { fields: [{ name: "total", type: "decimal", description: "All" }] } };
  model.proposes.push({ title: "x", tables });
  const second = await making({ wish: "total", name: "in", files: "notes/in" });
  const own = (await second.made).definition;
  expect(plainUri(own ?? "")).toBe(plainUri(`${N}/in 2.extraction.json`));
  expect(await text(own)).toEqual({ title: "in", files: ["notes/in"], tables });
  // all names of the folder are among what is read, and one is found all the same
  for (const [files, at] of [
    ["notes", "notes/All"],
    ["notes/in/*", "notes/in/All"],
  ]) {
    const all = await making({ wish: "total", name: "All", files });
    expect(plainUri((await all.made).definition ?? "")).toBe(`resource://${at}.extraction.json`);
  }
}, 60_000);
