// Forms that run a DataAction (statewalker/statewalker-root#1253), inside workerd, whose scripts run in
// Workers of their own: what an action changed is in what the page shows next, and who may run one.

import { Subscriber } from "@statewalker/core.host/testing";
import { testHost } from "@statewalker/core.host.node/testing";
import { Build } from "@statewalker/fragment.build/api";
import { ListRuns, RunScript, SetGrant } from "@statewalker/fragment.scripts/api";
import { SaveAnswer } from "@statewalker/fragment.sql-tables/api";
import { beforeAll, expect, test, vi } from "vitest";
import type { Block, BlockOf } from "../src/api.js";
import { OpenPage, ReadPage } from "../src/api.js";
import { startWithScripts, uri, withEngine } from "./app.js";

const inWorkerd = test.runIf(testHost === "workerd");
beforeAll(withEngine);
const WAIT = { timeout: 15_000, interval: 200 };

const TABLE = "create table if not exists guests (id integer primary key, name text, beds integer)";
const SOURCES = {
  // a loader: what the project keeps, as a table
  "guests.csv.ts": `export default async (_, { sql }) => {
  await sql("${TABLE}");
  const rows = await sql("select * from guests order by id");
  return ["id,name,beds", ...rows.map((r) => [r.id, r.name, r.beds].join(","))].join("\\n");
};
`,
  // a loader that no action makes old
  "apart.csv.ts": `export default () => "made\\n" + Date.now();\n`,
  "save.action.ts": `export default async ({ id, name, beds }, { sql }) => {
  if (!name) throw new Error("A guest has a name");
  await sql("${TABLE}");
  if (id) await sql("update guests set name = ?, beds = ? where id = ?", name, beds, id);
  else await sql("insert into guests (name, beds) values (?, ?)", name, beds);
  return "Kept " + name;
};
`,
  // at first it reads nothing of the project
  "later.csv.ts": `export default () => "n\\n0\\n";`,
  "later.sql": "select n from later",
  "later.action.ts": `export default ({ n }, { sql }) => sql("create table later as select " + Number(n) + " as n");`,
  "note.action.ts": `export default async ({ text }, { files }) => {
  await files.write("out/notes.csv", "text\\n" + text + "\\n");
};
`,
  // the same through a command of the platform
  "told.action.ts": `export default ({ text }, { call }) =>
  call("org.statewalker.sql-tables/save", {
    files: ["resource://notes/lab/out/first.csv"],
    sql: "select '" + text + "' as text",
    to: "resource://notes/lab/out/notes.csv",
    replace: true,
  });
`,
  // what reads that file alone
  "copied.csv.ts": `export default (_, { files }) => files.read("out/notes.csv");\n`,
  "copied.sql": "select text from copied",
  "out/first.csv": "n\n1\n",
  "guests.sql": `select 'form' as component, 'save.action.ts' as action, 'A guest' as title;
select 'name' as name, 'Name' as label, true as required
union all by name select 'beds' as name, 'Beds' as label, 'number' as kind, 1 as value;
select name, beds from guests order by id;
select made from apart;
select 'form' as component, 'save.action.ts' as action, 'Another name' as title;
select 'id' as name, 'hidden' as kind, id as value from guests where id = 1;
select 'name' as name, name as value, (select list(name order by name) from guests) as options
from guests where id = 1;
`,
  "out/notes.csv": "text\nfirst\n",
  "out/notes.sql": "select text from notes",
};
const file = uri("lab/guests.sql");
type App = Awaited<ReturnType<typeof startWithScripts>>["app"];
const shown = async (app: App, of = file) =>
  (await app.run(ReadPage, { file: of })).content as Block[];
const tablesOf = (blocks: Block[]) =>
  blocks.filter((b): b is BlockOf<"table"> => b.type === "table").map((b) => b.rows);
const send = (app: App, form: Block | undefined, input: object) => {
  const { project, action } = form as BlockOf<"form">;
  return app.run(RunScript, { project, file: action, input });
};

inWorkerd("a form adds a row and changes one, and the page shows it", async () => {
  const { app } = await startWithScripts(SOURCES);
  const before = await shown(app);
  expect(before[0]).toMatchObject({
    type: "form",
    title: "A guest",
    action: "save.action.ts",
    fields: [
      { name: "name", label: "Name", kind: "text", value: "", required: true },
      { name: "beds", kind: "number", value: 1 },
    ],
  });
  const [none, apart] = tablesOf(before);
  expect(none).toEqual([]);

  const { surfaceId } = await app.run(OpenPage, { file });
  const tab = new Subscriber("alice", await app.connect("alice"));
  await tab.until(() => tab.model(surfaceId)?.uri);
  expect(tab.model(surfaceId)).toMatchObject({ project: uri("lab"), writes: true });
  const { rev } = tab.model(surfaceId);

  const done = await send(app, before[0], { name: "Ada", beds: 2 });
  expect(done).toMatchObject({ state: "ok", answer: '"Kept Ada"' });
  // an open page is told
  await tab.until(() => tab.model(surfaceId).rev !== rev);
  const after = await shown(app);
  expect(tablesOf(after)).toEqual([[["Ada", 2]], apart]);

  // the form filled with that row changes it
  const form = after.at(-1);
  expect(form).toMatchObject({
    fields: [
      { name: "id", kind: "hidden", value: 1 },
      { name: "name", value: "Ada", options: [{ value: "Ada", label: "Ada" }] },
    ],
  });
  await send(app, form, { id: 1, name: "Grace", beds: 3 });
  expect(tablesOf(await shown(app))[0]).toEqual([["Grace", 3]]);
  const wrong = await send(app, form, { id: 1, name: "" });
  expect(wrong).toMatchObject({ state: "failed", error: { message: "A guest has a name" } });
});

inWorkerd("the page that shows it asks again, and nothing runs by itself after", async () => {
  const { app } = await startWithScripts(SOURCES);
  const [form] = await shown(app);
  await send(app, form, { name: "Ada", beds: 2 });
  await shown(app);
  const runs = async () => (await app.run(ListRuns, { project: "lab" })).runs.length;
  const now = await runs();
  await shown(app);
  await new Promise((r) => setTimeout(r, 1000));
  expect(await runs()).toBe(now);
});

inWorkerd("a file that an action writes, where it is granted, is news to the page", async () => {
  const { app } = await startWithScripts(SOURCES);
  const notes = uri("lab/out/notes.sql");
  const input = { project: "lab", file: "note.action.ts", input: { text: "second" } };
  expect(await app.run(RunScript, input)).toMatchObject({ state: "failed" });
  await app.run(SetGrant, { project: "lab", folder: "out", commands: [SaveAnswer.id] });
  const { surfaceId } = await app.run(OpenPage, { file: notes });
  const tab = new Subscriber("alice", await app.connect("alice"));
  await tab.until(() => tab.model(surfaceId)?.uri);
  const { rev } = tab.model(surfaceId);
  expect(await app.run(RunScript, input)).toMatchObject({ state: "ok" });
  await tab.until(() => tab.model(surfaceId).rev !== rev);
  await vi.waitFor(
    async () => expect(tablesOf(await shown(app, notes))[0]).toEqual([["second"]]),
    WAIT,
  );
  // the same through a command, for a page of data made from that file
  const copied = uri("lab/copied.sql");
  expect(tablesOf(await shown(app, copied))[0]).toEqual([["second"]]);
  const other = (await app.run(OpenPage, { file: copied })).surfaceId;
  await tab.until(() => tab.model(other)?.uri);
  // what came of the writing before is over
  await new Promise((r) => setTimeout(r, 1000));
  const then = tab.model(other).rev;
  const told = { project: "lab", file: "told.action.ts", input: { text: "third" } };
  expect(await app.run(RunScript, told)).toMatchObject({ state: "ok" });
  await tab.until(() => tab.model(other).rev !== then);
  await vi.waitFor(
    async () => expect(tablesOf(await shown(app, copied))[0]).toEqual([["third"]]),
    WAIT,
  );
});

inWorkerd("who only reads the project sees the form, and can't send it", async () => {
  const { app } = await startWithScripts(SOURCES);
  await app.call("share", "carol", "viewer");
  const { surfaceId } = await app.runAs("carol", OpenPage, { file });
  const tab = new Subscriber("carol", await app.connect("carol"));
  await tab.until(() => tab.model(surfaceId)?.uri);
  expect(tab.model(surfaceId).writes).toBe(false);
  const input = { project: "lab", file: "save.action.ts", input: { name: "Eve", beds: 1 } };
  await expect(app.runAs("carol", RunScript, input)).rejects.toThrow();
});

inWorkerd("a loader that failed for want of what an action then makes is asked again", async () => {
  const { app, write } = await startWithScripts(SOURCES);
  const later = uri("lab/later.sql");
  expect(tablesOf(await shown(app, later))).toEqual([[[0]]]);
  await write(
    "later.csv.ts",
    `export default async (_, { sql }) => "n\\n" + (await sql("select n from later"))[0].n + "\\n";`,
  );
  await app.run(Build, { project: "lab" });
  // what was made before stays
  expect(tablesOf(await shown(app, later))).toEqual([[[0]]]);
  const input = { project: "lab", file: "later.action.ts", input: { n: 7 } };
  expect(await app.run(RunScript, input)).toMatchObject({ state: "ok" });
  expect(tablesOf(await shown(app, later))).toEqual([[[7]]]);
});
