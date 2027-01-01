// Notebooks that ask the project's tables (statewalker/statewalker-root#1230): what a page's `sql`
// cells are compiled to, the files a page reads, answers saved as the site is built and saved again
// when their data changes, and what a site can't have, told at the cell's line. The engine is a
// stand-in here: org.statewalker.sql-tables tests its own, and the kitchen sink app both together.

// biome-ignore-all lint/suspicious/noTemplateCurlyInString: the notebooks' own expressions
import { adapter, defineFragment } from "@statewalker/core.sdk";
import { Build, ListProblems, type ProjectProblem } from "@statewalker/fragment.build/api";
import {
  SITE_CODE,
  type SiteFile,
  SqlSites,
  type SqlSitesApi,
} from "@statewalker/fragment.sql-tables/api";
import { Delete, ReadFile, StatFile } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import { ID, type PageDatabase } from "../src/api.js";
import { pageOf } from "../src/page.js";
import { siteOf } from "../src/site.js";
import { start, until } from "./app.js";

const URLS = { cdn: "https://cdn/", origin: "https://cdn", runtime: "/runtime.js" };
const SITE = siteOf("lab", {}, []);
const block = (info: string, code: string) => `\`\`\`${info}\n${code}\n\`\`\`\n`;
const DAYS: PageDatabase = { key: "notes/", files: [{ path: "notes/days.csv", name: "days.csv" }] };
const make = (text: string, databases?: Record<string, PageDatabase>) => {
  const sql = databases && { code: "_sql/sql.js", databases };
  const made = pageOf("notes/a.md", text, URLS, SITE, sql);
  return { ...made, code: made.script?.code ?? "" };
};

test("a sql cell asks its folder's tables, shown as a table; what stands in ${…} is given apart", () => {
  const { code, asks, needs, problems } = make(
    block("sql output=rows", "select * from days where city = ${city}"),
    { "": DAYS },
  );
  expect(problems).toEqual([]);
  expect(code).toContain('import {define, main, sql} from "/runtime.js";');
  expect(code).toContain('import {database} from "../_sql/sql.js";');
  expect(code).toContain(
    'main.builtin("db", [], () => database([{"name":"days.csv","at":"./days.csv"}], import.meta.url, sql));',
  );
  expect(code).toMatch(/"output":"rows".*"displayMode":"table"/);
  expect(code).toContain("${city}");
  expect(asks).toEqual({ live: true, saved: [] });
  // nothing of DuckDB on the CDN
  expect(needs?.library).toEqual(["stdlib/inputs"]);
});

test("a cell names a database of the project; a notebook's own db stays its own", () => {
  const shop: PageDatabase = {
    key: "data/shop.database.json",
    files: [{ path: "data/my sales.csv", name: "my sales.csv", tables: [{ name: "sales" }] }],
  };
  const said = "../data/shop.database.json";
  const { code, problems } = make(
    block(`sql database=${said}`, "select 1") + block(`sql database=${said}`, "select 2"),
    { "": DAYS, [said]: shop },
  );
  expect(problems).toEqual([]);
  expect(code.match(/main\.builtin/g)).toHaveLength(1);
  expect(code).toContain('main.builtin("db$1", [], () => database([{"name":"my sales.csv"');
  expect(code).toContain('"at":"../data/my%20sales.csv"');

  const own = make(
    block("js", "const db = DuckDBClient.of({ days: [{ a: 1 }] });") + block("sql", "from days"),
    { "": DAYS },
  );
  expect(own.code).toContain('main.builtin("DuckDBClient", [], () => clientOf(sql));');
  expect(own.code).not.toContain('main.builtin("db"');
  expect(own.asks).toEqual({ live: true, saved: [] });
});

test("a saved cell reads its answer, and needs no engine; the same query is saved once", () => {
  const { code, asks, needs, problems } = make(
    block("sql save output=a", "select 1") + block("sql save output=b", "select 1"),
    { "": DAYS },
  );
  expect(problems).toEqual([]);
  expect(asks?.live).toBe(false);
  expect(asks?.saved).toEqual([
    { out: expect.any(String), query: "select 1", key: "notes/", line: 2 },
  ]);
  const [{ out = "" } = {}] = asks?.saved ?? [];
  expect(out).toMatch(/^notes\/a\.html\.\w+\.json$/);
  expect(code).toContain(
    `main.builtin("saved$1", [], () => saved("./${out.split("/").pop()}", import.meta.url));`,
  );
  expect(code).not.toContain("select 1");
  expect(code).not.toContain("days.csv");
  expect(needs?.library).toEqual(["stdlib/inputs"]);
});

test("what can't be asked or saved is told at the cell's line", () => {
  const databases: Record<string, PageDatabase> = {
    "": {
      key: "notes/",
      files: [
        { path: "secret.csv", name: "secret.csv", left: "excluded" },
        { path: "resource://w/other/far.csv", name: "far.csv", left: "outside" },
      ],
    },
    "none.database.json": { key: "x", files: [], problem: "it is not in the project" },
  };
  const told = (text: string, its: typeof databases | undefined = databases) =>
    make(text, its).problems.map(({ line, severity, message }) => [line, severity, message]);
  expect(told(block("sql save", "select ${x}"))).toEqual([
    [2, "error", expect.stringContaining("a value of the page")],
  ]);
  expect(told(block("sql save database=var:mine", "select 1"))).toEqual([
    [2, "error", expect.stringContaining("not one of var:mine")],
  ]);
  expect(told(block("sql database=none.database.json", "select 1"))).toEqual([
    [2, "error", "none.database.json: it is not in the project"],
  ]);
  expect(told(block("sql", "from secret join far"))).toEqual([
    [2, "warning", expect.stringContaining("secret.csv is left out")],
    [2, "warning", expect.stringContaining("another project")],
  ]);
  expect(told(block("sql save", "from far"))).toEqual([
    [2, "warning", expect.stringContaining("another project")],
  ]);
  // a path that leaves the project, and a folder's database with a mistake in it
  expect(told(block("sql database=../../../x.database.json", "select 1"))).toEqual([
    [2, "error", expect.stringContaining("not in the project")],
  ]);
  const wrong = { "": { key: "notes/", files: [], problem: "Unexpected token" } };
  for (const how of ["sql", "sql save"])
    expect(told(block(how, "from days"), wrong)).toEqual([
      [2, "error", "The database of this folder can't be read: Unexpected token"],
    ]);
  const mine = block("js", "const db = DuckDBClient.of({});") + block("sql", "from days");
  expect(told(mine, wrong)).toEqual([]);
  // the answer alone may be in the site
  expect(told(block("sql save", "from secret"))).toEqual([]);
  expect(make(block("sql save", "select 1")).problems).toHaveLength(1);
});

const NB = "resource://w/nb";

/** Answers with the files it is given, as text; `broken` fails. */
const asked: string[] = [];
const standIn = defineFragment({
  id: "tests.sql",
  title: "SQL",
  contributes: [
    adapter<SqlSitesApi>(SqlSites, () => ({
      kind: (name) =>
        name.endsWith(".database.json") ? "database" : name.endsWith(".csv") ? "table" : undefined,
      tables: (text) => {
        const { tables } = JSON.parse(text) as { tables: Record<string, string> };
        return Object.entries(tables).map(([name, file]) => ({
          uri: `resource://w/${file}`,
          name: file.split("/").pop() ?? "",
          tables: [{ name }],
        }));
      },
      answer: async (files: readonly SiteFile[], sql) => {
        asked.push(sql);
        if (sql === "broken") throw new Error("No such table");
        const rows: string[][] = [];
        for (const { name, read } of files) {
          const chunks: Uint8Array[] = [];
          for await (const chunk of read?.() ?? []) chunks.push(chunk);
          rows.push([name, Buffer.concat(chunks).toString()]);
        }
        return { columns: [], rows } as never;
      },
      file: async (name) => new TextEncoder().encode(name),
    })),
  ],
});

test("a site has its data, the engine it asks with, and saved answers, asked again when data changes", async () => {
  const app = await start(["w"], [standIn]);
  const { alice, write, ok } = app;
  const read = async (path: string) =>
    (await ok<{ text: string }>(alice, ReadFile, { uri: `${NB}/build/${path}` })).text;
  const exists = async (path: string) =>
    (await ok<{ exists: boolean }>(alice, StatFile, { uri: `${NB}/build/${path}` })).exists;
  const problems = async () =>
    (await ok<{ problems: ProjectProblem[] }>(alice, ListProblems, {})).problems;
  const manifest = { name: "nb", builders: [{ id: ID, packages: "cdn", exclude: ["raw/"] }] };
  await write(alice, `${NB}/.project/manifest.json`, JSON.stringify(manifest));
  await write(alice, `${NB}/days.csv`, "a\n1\n");
  await write(alice, `${NB}/raw/secret.csv`, "s\n1\n");
  await write(
    alice,
    `${NB}/raw/all.database.json`,
    JSON.stringify({ tables: { secret: "nb/raw/secret.csv" } }),
  );
  const saving = `# A\n\n${block("sql save", "from days")}`;
  await write(alice, `${NB}/a.md`, saving);
  await write(
    alice,
    `${NB}/b.md`,
    `# B\n\n${block("sql save database=raw/all.database.json", "from secret")}`,
  );
  await ok(alice, Build, { project: "nb" });
  expect(await problems()).toEqual([]);

  // answers alone: the small module, and nothing of the engine or of what is kept out
  const fileOf = async (page: string) =>
    /saved\("\.\/([^"]+)"/.exec(await read(`${page}.html.js`))?.[1] ?? "";
  const answer = await fileOf("a");
  expect(JSON.parse(await read(answer)).rows).toEqual([["days.csv", "a\n1\n"]]);
  expect(JSON.parse(await read(await fileOf("b"))).rows).toEqual([["secret.csv", "s\n1\n"]]);
  expect(await exists("raw/secret.csv")).toBe(false);
  expect(await read(`_sql/${SITE_CODE}`)).toBe(SITE_CODE);
  expect(await exists("_sql/engine.js")).toBe(false);

  // the data changes: that answer is asked again, and no other
  asked.length = 0;
  await write(alice, `${NB}/days.csv`, "a\n2\n");
  await until(async () => (await read(answer)).includes("a\\n2"));
  expect(asked).toEqual(["from days"]);

  // a query that fails is told at its line
  await write(alice, `${NB}/b.md`, `# B\n\n${block("sql save", "broken")}`);
  await until(async () => (await problems()).length);
  expect(await problems()).toEqual([
    expect.objectContaining({
      path: "b.md",
      line: 4,
      severity: "error",
      message: "Its answer is not saved. No such table",
    }),
  ]);

  // a cell that asks as the page runs brings the engine; without one, it goes, as saved answers do
  await write(alice, `${NB}/b.md`, `# B\n\n${block("sql", "from days")}`);
  await until(async () => (await exists("_sql/engine.js")) && !(await problems()).length);
  expect(await read("b.html.js")).toContain('database([{"name":"days.csv","at":"./days.csv"}]');
  await ok(alice, Delete, { uri: `${NB}/b.md`, confirm: false });
  await write(alice, `${NB}/a.md`, "# A\n");
  for (const path of [`_sql/${SITE_CODE}`, "_sql/engine.js", answer])
    await until(async () => !(await exists(path)));
});
