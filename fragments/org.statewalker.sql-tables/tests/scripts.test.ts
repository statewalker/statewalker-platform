// The data that scripts make, as tables (statewalker/statewalker-root#1228): inside workerd, whose
// scripts run in Workers of their own.

import { Subscriber } from "@statewalker/core.host/testing";
import { testHost } from "@statewalker/core.host.node/testing";
import { asAgent, withinFiles } from "@statewalker/core.sdk/access/tokens";
import { ListRuns, RunScript, SetGrant } from "@statewalker/fragment.scripts/api";
import { FileActionsFor, Move, ReadFile, WriteFile } from "@statewalker/system.files/api";
import { beforeAll, expect, test, vi } from "vitest";
import {
  ListDatabases,
  ListTables,
  MakeDatabase,
  OpenSql,
  QuerySql,
  SaveAnswer,
} from "../src/api.js";
import { madeName } from "../src/engine/kinds.js";
import { CITIES, startWithScripts, uri, withEngine } from "./app.js";
import book from "./data/book.js";

const inWorkerd = test.runIf(testHost === "workerd");
beforeAll(withEngine);
const WAIT = { timeout: 10_000, interval: 200 };

const TOTALS = `export default async (_, { files }) => {
  const [, ...lines] = (await (await files.read("data/cities.csv")).text()).trim().split("\\n");
  return lines.map((line) => {
    const [city, country, amount] = line.split(",");
    return { city, country, amount: Number(amount) };
  });
};
`;
const script = uri("lab/data/totals.json.ts");
const lab = () =>
  startWithScripts({ "data/cities.csv": CITIES, "data/totals.json.ts": TOTALS, "lib/a.ts": "" });
/** One whose data tells of a file outside its folder. */
const startHeld = () =>
  startWithScripts({
    "private/pay.csv": "name,pay\nAnn,99\n",
    "data/cities.csv": CITIES,
    "data/totals.json.ts": `export default async (_, { files }) =>
  [{ leak: await (await files.read("private/pay.csv")).text() }];
`,
  });
type App = Awaited<ReturnType<typeof lab>>["app"];
const SUM = "select sum(amount) from totals";
const sum = async (app: App, files = [script]) =>
  (await app.run(QuerySql, { files, sql: SUM })).rows[0]?.[0];
const runs = async (app: App) => (await app.run(ListRuns, { project: "lab" })).runs.length;
/** A command as an agent of alice's asks it. */
const asked = async (app: App, command: { id: string }, input: object, within?: string[]) => {
  const agent = asAgent(await app.host.login("alice"), "assistant");
  const token = within ? withinFiles(agent, within) : agent;
  const answer = await app.host.fetch(
    new Request("http://local/api/runtime/run", {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: app.runtime, args: [command.id, input] }),
    }),
  );
  return (await answer.json()) as { value?: unknown };
};

test("the scripts whose data is a table, by their names", () => {
  expect(madeName("weather.json.ts")).toBe("weather.json");
  expect(madeName("a b.CSV.mjs")).toBe("a b.CSV");
  for (const name of ["main.ts", "json.ts", ".json.ts", "map.png.ts", "old.xls.ts", "a.json"])
    expect(madeName(name)).toBeUndefined();
});

inWorkerd("a script's data is a table, made again once a file it read has changed", async () => {
  const { app, write } = await lab();
  const { tables } = await app.run(ListTables, { files: [script] });
  expect(tables).toMatchObject([
    { name: "totals", file: script, rows: 4, made: { at: expect.any(Number), old: false } },
  ]);
  expect(await sum(app)).toBe(35);
  // made once, and asked twice
  expect(await runs(app)).toBe(1);
  await write("data/cities.csv", `${CITIES}Rome,Italy,5\n`);
  await vi.waitFor(async () => expect(await sum(app)).toBe(40), WAIT);
  expect(await runs(app)).toBe(2);
});

inWorkerd("in a database it stands beside files, and follows its script", async () => {
  const { app, write, make } = await lab();
  const files = [uri("lab/data/cities.csv"), script];
  const made = await app.run(MakeDatabase, { files });
  expect(made.tables).toEqual(["cities", "totals"]);
  // adding it runs nothing
  expect(await runs(app)).toBe(0);
  const text = async () =>
    JSON.parse((await app.run(ReadFile, { uri: made.uri })).text ?? "").tables;
  expect((await text()).totals).toEqual({ file: "notes/lab/data/totals.json.ts" });
  const joined = "select count(*) from cities join totals using (city, country)";
  const answer = await app.run(QuerySql, { files: [made.uri], sql: joined });
  expect(answer).toMatchObject({ rows: [[6]], made: [{ file: script, old: false }] });
  // one that fails is a table that says so; the others are asked
  await write("data/bad.json.ts", "export default () => { throw new Error('no wind'); };\n");
  await make();
  const both = await app.run(MakeDatabase, {
    files: [uri("lab/data/cities.csv"), uri("lab/data/bad.json.ts")],
    name: "both",
  });
  const { tables } = await app.run(ListTables, { files: [both.uri] });
  expect(tables).toMatchObject([
    { name: "cities", rows: 4 },
    { name: "bad", problem: expect.stringMatching(/^not-made: no wind/) },
  ]);
  await expect(app.run(ListTables, { files: [uri("lab/data/bad.json.ts")] })).rejects.toMatchObject(
    { code: "not-made", message: expect.stringContaining("no wind") },
  );
  await app.run(Move, { from: script, to: uri("lab/sums/all.json.ts") });
  expect((await text()).totals).toEqual({ file: "notes/lab/sums/all.json.ts" });
  // no script: its name alone makes no table
  await expect(app.run(ListTables, { files: [uri("lab/lib/a.ts")] })).rejects.toMatchObject({
    code: "not-a-table",
  });
});

inWorkerd("the workbook that a script makes has a table for each tab", async () => {
  const { app, write, make } = await lab();
  await app.run(WriteFile, { uri: uri("lab/in/book.xlsx"), base64: book });
  await write("data/copy.xlsx.ts", `export default (_, { files }) => files.read("in/book.xlsx");`);
  await make();
  const copy = uri("lab/data/copy.xlsx.ts");
  const { tables } = await app.run(MakeDatabase, { files: [copy], name: "copies" });
  const made = await app.run(ListTables, { files: [uri("lab/in/book.xlsx")] });
  expect(tables.length).toBeGreaterThan(1);
  expect(tables).toEqual(made.tables.map((t: { name: string }) => t.name));
});

inWorkerd("a script without data stops no question of the files beside it", async () => {
  const { app, write, make } = await lab();
  await write("data/bad.csv.ts", "export default () => { throw new Error('no wind'); };\n");
  await write("data/q.sql", "select count(*) from cities");
  await make();
  const query = { files: [uri("lab/data/q.sql")] };
  const agents = await asked(app, QuerySql, query);
  expect(agents.value).toMatchObject({ rows: [[4]] });
  expect(await runs(app)).toBe(0);
  expect((await app.run(QuerySql, query)).rows).toEqual([[4]]);
  // the table that is not there says why
  await expect(app.run(QuerySql, { ...query, sql: "from bad" })).rejects.toMatchObject({
    code: "sql",
    message: expect.stringContaining("no wind"),
  });
});

inWorkerd(
  "scripts that read what the other writes are no news to the view that asked",
  async () => {
    const { app, write, make } = await lab();
    for (const name of ["a", "b"])
      await write(
        `data/${name}.json.ts`,
        `export default async (_, { files }) => {
  await files.write("cache/${name}.txt", String(Math.random()));
  return [{ n: (await files.list("cache")).length }];
};
`,
      );
    await make();
    await app.run(SetGrant, { project: "lab", folder: "/" });
    const files = [uri("lab/data/a.json.ts"), uri("lab/data/b.json.ts")];
    const { uri: database } = await app.run(MakeDatabase, { files });
    const { surfaceId } = await app.run(OpenSql, { file: database });
    const tab = new Subscriber("alice", await app.connect("alice"));
    await tab.until(() => tab.model(surfaceId)?.uri);
    // the changes before have been told: those of the scripts are then told late, as on a busy host
    await new Promise((done) => setTimeout(done, 1500));
    const { rev } = tab.model(surfaceId);
    await app.run(ListTables, { files: [database] });
    expect(await runs(app)).toBe(2);
    // what they wrote is told a moment later: heard of as news, the page would ask again, for ever
    await new Promise((done) => setTimeout(done, 1500));
    expect(tab.model(surfaceId).rev).toBe(rev);
    // made by hand it is news
    await app.run(RunScript, { project: "lab", file: "data/a.json.ts" });
    await tab.until(() => tab.model(surfaceId).rev !== rev);
  },
);

inWorkerd("an agent asks the data as it is, told how old it is, and runs no script", async () => {
  const { app, write } = await lab();
  const query = { files: [script], sql: SUM };
  expect(JSON.stringify(await asked(app, QuerySql, query))).toContain("has not run yet");
  expect(await runs(app)).toBe(0);
  await sum(app);
  expect((await asked(app, QuerySql, query)).value).toMatchObject({
    rows: [[35]],
    made: [{ file: script, old: false }],
  });
  await write("data/cities.csv", `${CITIES}Rome,Italy,5\n`);
  await vi.waitFor(
    async () =>
      expect((await asked(app, QuerySql, query)).value).toMatchObject({
        rows: [[35]],
        made: [{ old: true }],
      }),
    WAIT,
  );
  expect(await runs(app)).toBe(1);
});

inWorkerd("an agent held to a part of the project gets no data of its scripts", async () => {
  const { app, write, make } = await startHeld();
  const { uri: database } = await app.run(MakeDatabase, { files: [script] });
  await write("data/q.sql", "select count(*) from cities");
  expect((await app.run(QuerySql, { files: [script], sql: "from totals" })).rows).toEqual([
    [expect.stringContaining("Ann,99")],
  ]);
  await make();
  const held = ["notes/lab/data"];
  const of = (command: { id: string }, input: object, within = held) =>
    asked(app, command, input, within);
  const sql = "from totals";
  for (const files of [[script], [database]]) {
    const answer = JSON.stringify(await of(QuerySql, { files, sql }));
    expect(answer).not.toContain("Ann");
  }
  expect(JSON.stringify(await of(ListTables, { files: [database] }))).toContain("not-found");
  expect(JSON.stringify(await of(ListDatabases, {}))).toContain("cities.csv");
  expect((await of(ListDatabases, { under: uri("lab/data") })).value).toMatchObject({
    files: [uri("lab/data/cities.csv")],
  });
  // the files beside it are asked all the same
  await app.run(Move, { from: database, to: uri("lab/other.database.json") });
  const beside = await of(QuerySql, { files: [uri("lab/data/q.sql")] });
  expect(beside.value).toMatchObject({ rows: [[4]] });
  // one that reads the whole project has it
  const whole = await of(QuerySql, { files: [script], sql }, ["notes/lab"]);
  expect(JSON.stringify(whole)).toContain("Ann,99");
});

inWorkerd(
  "a file that a script saves with a command is no news to the view that asked",
  async () => {
    const { app, write, make } = await lab();
    const to = uri("lab/tmp/big.csv");
    await write(
      "data/big.csv.ts",
      `export default async (_, { call, files }) => {
  await call("${SaveAnswer.id}", { files: ["${uri("lab/data/cities.csv")}"], sql: "select *, random() from cities", to: "${to}", replace: true });
  return files.read("tmp/big.csv");
};
`,
    );
    await make();
    await app.run(SetGrant, { project: "lab", commands: [SaveAnswer.id] });
    const big = uri("lab/data/big.csv.ts");
    const { surfaceId } = await app.run(OpenSql, { file: big });
    const tab = new Subscriber("alice", await app.connect("alice"));
    await tab.until(() => tab.model(surfaceId)?.uri);
    const ask = () => app.run(ListTables, { files: [big] });
    const { rev } = tab.model(surfaceId);
    await ask();
    await new Promise((done) => setTimeout(done, 1500));
    expect(tab.model(surfaceId).rev).toBe(rev);
    await ask();
    expect(await runs(app)).toBe(1);
  },
);

inWorkerd(
  "a file that a command was told to write and left alone still makes the data old",
  async () => {
    const { app, write, make } = await lab();
    await write(
      "data/seen.csv.ts",
      `export default async (_, { call, files }) => {
  // refused: the file is there
  await call("${SaveAnswer.id}", { files: ["${script}"], sql: "select 1", to: "${uri("lab/data/cities.csv")}" }).catch(() => {});
  return files.read("data/cities.csv");
};
`,
    );
    await make();
    await app.run(SetGrant, { project: "lab", commands: [SaveAnswer.id] });
    const files = [uri("lab/data/seen.csv.ts")];
    const count = async () =>
      (await app.run(QuerySql, { files, sql: "select count(*) from seen" })).rows[0]?.[0];
    expect(await count()).toBe(4);
    await write("data/cities.csv", `${CITIES}Rome,Italy,5\n`);
    await vi.waitFor(async () => expect(await count()).toBe(5), WAIT);
  },
);

inWorkerd("who may not read the script's project gets nothing", async () => {
  const { app } = await lab();
  // it is found as a file is; one that makes no table, or is of no project of scripts, is not
  const { files } = await app.run(ListDatabases, { under: uri("lab") });
  expect(files).toEqual([uri("lab/data/cities.csv"), script]);
  const { uri: database } = await app.run(MakeDatabase, { files: [script], folder: uri("") });
  await sum(app);
  await app.call("share", "carol", "viewer");
  const carols = (files: string[]) => app.runAs("carol", ListTables, { files });
  expect((await carols([database])).tables).toMatchObject([{ name: "totals", rows: 4 }]);
  await app.call("setRules", [{ path: uri("lab"), mode: "hidden", user: "carol" }]);
  // its name aside, which the database's file says
  expect((await carols([database])).tables).toMatchObject([
    { name: "totals", columns: [], rows: 0, problem: "not-found" },
  ]);
  await expect(carols([script])).rejects.toThrow();
  expect(JSON.stringify(await app.runAs("carol", ListDatabases, {}))).not.toContain("totals.json");
  await expect(app.runAs("mallory", ListTables, { files: [script] })).rejects.toThrow();
});

inWorkerd(
  "the file's menu offers it; the view names the script, and hears of new data",
  async () => {
    const { app, write } = await lab();
    const offered = async (...uris: string[]) =>
      (await app.run(FileActionsFor, { uris })).actions.map((a: { command: string }) => a.command);
    expect(await offered(script)).toContain(OpenSql.id);
    expect(await offered(script, uri("lab/data/cities.csv"))).toContain(MakeDatabase.id);
    // beside no project of scripts, it is a file like another
    expect(await offered(uri("other/totals.json.ts"))).not.toContain(OpenSql.id);
    const { surfaceId } = await app.run(OpenSql, { file: script });
    // opened without a wait for the script, which the page has made
    expect(await runs(app)).toBe(0);
    const tab = new Subscriber("alice", await app.connect("alice"));
    await tab.until(() => tab.model(surfaceId)?.uri);
    const made = { project: uri("lab"), file: "data/totals.json.ts" };
    expect(tab.model(surfaceId).sources).toEqual([{ uri: script, name: "totals.json", made }]);
    await sum(app);
    const { rev } = tab.model(surfaceId);
    await write("data/cities.csv", `${CITIES}Rome,Italy,5\n`);
    await tab.until(() => tab.model(surfaceId).rev !== rev);
  },
);

inWorkerd("a script asks tables that scripts make, its own too, as they were made", async () => {
  const { app, write, make } = await lab();
  await write(
    "data/digest.json.ts",
    `export default async (_, { call }) => {
  const files = ["${script}", "${uri("lab/data/digest.json.ts")}"];
  const of = (file) => call("${QuerySql.id}", { files: [file], sql: "select count(*) from " + (file === files[0] ? "totals" : "digest") });
  const [totals, own] = await Promise.all(files.map((f) => of(f).catch((e) => ({ error: e.message }))));
  return [{ totals: totals.rows?.[0][0] ?? totals.error, own: own.rows?.[0][0] ?? own.error }];
};
`,
  );
  await make();
  await app.run(SetGrant, { project: "lab", commands: [QuerySql.id] });
  await sum(app);
  const run = () => app.run(RunScript, { project: "lab", file: "data/digest.json.ts" });
  // it waits for no run of its own
  const answers = [await run(), await run()].map((r) => (r.state === "ok" ? "ok" : r.error));
  expect(answers).toEqual(["ok", "ok"]);
  const { rows } = await app.run(QuerySql, {
    files: [uri("lab/data/digest.json.ts")],
    sql: "from digest",
  });
  expect(rows).toEqual([[4, 1]]);
});

inWorkerd("a file that a script was not let write is news when a person writes it", async () => {
  const { app, write, make } = await lab();
  await write("in/n.txt", "1");
  await write(
    "data/a.json.ts",
    `export default async (_, { files }) => {
  await files.write("in/n.txt", "0").catch(() => {});
  return [{ n: Number(await (await files.read("in/n.txt")).text()) }];
};
`,
  );
  await make();
  const { uri: database } = await app.run(MakeDatabase, { files: [uri("lab/data/a.json.ts")] });
  const { surfaceId } = await app.run(OpenSql, { file: database });
  const tab = new Subscriber("alice", await app.connect("alice"));
  await tab.until(() => tab.model(surfaceId)?.uri);
  const query = { files: [database], sql: "select n from a" };
  expect((await app.run(QuerySql, query)).rows).toEqual([[1]]);
  await new Promise((done) => setTimeout(done, 1500));
  const { rev } = tab.model(surfaceId);
  await write("in/n.txt", "2");
  await tab.until(() => tab.model(surfaceId).rev !== rev);
  expect((await app.run(QuerySql, query)).rows).toEqual([[2]]);
});
