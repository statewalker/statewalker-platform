// The charts of a page: what the model asks for against the table, the cell, and the copies.

// biome-ignore-all lint/suspicious/noTemplateCurlyInString: words of a file

import { expect, test } from "vitest";
import {
  cellOf,
  chartOf,
  copyOf,
  type DataFolder,
  followTables,
  keepCopy,
  notYours,
  type PageChart,
} from "../src/charts.js";
import { emptyPage, emptyState, readState } from "../src/state.js";

const rows = [
  { room: "Bath", year: "2025", cost: "1,5", note: "a" },
  { room: "Hall", year: "2026", cost: "2", note: "b" },
];
const many = Array.from({ length: 31 }, (_, i) => ({ room: `r${i}`, cost: i }));

test("a chart is what its table holds, or the reason why not", () => {
  expect(chartOf({ kind: "bar", x: "room", y: "cost" }, rows)).toEqual({
    kind: "bar",
    x: "room",
    y: "cost",
    along: "names",
    letters: 4,
  });
  expect(chartOf({ kind: "line", x: "year", y: "cost" }, rows)).toMatchObject({ along: "years" });
  for (const [asked, why] of [
    [{ kind: "pie", x: "room", y: "cost" }, "no kind"],
    [{ kind: "bar", x: "room", y: "price" }, "no column “price”"],
    [{ kind: "bar", x: "room", y: "note" }, "no column of numbers"],
    [{ kind: "bar", x: "cost", y: "cost" }, "no two columns"],
  ] as const)
    expect(chartOf(asked, rows)).toContain(why);
  expect(chartOf({ kind: "bar", x: "room", y: "cost" }, rows.slice(1))).toContain("single value");
  expect(chartOf({ kind: "bar", x: "room", y: "cost" }, many)).toContain("more than 30");
});

test("a copy has the columns drawn, as a page's cell reads them", () => {
  const table = [{ at: "2027-03-14 10:00", cost: "1,5", secret: "x", 'a "b", c': "1" }];
  expect(copyOf(table, ["at", "cost"])).toBe("at,cost\n2027-03-14T10:00,1.5\n");
  expect(copyOf(table, ['a "b", c'])).toBe('"a ""b"", c"\n1\n');
  expect(copyOf(table, ["none"])).toBeUndefined();
});

const chart: PageChart = {
  topic: "t",
  path: "a.csv",
  data: "a.csv",
  kind: "bar",
  x: "room",
  y: "cost",
  title: 'A "title"',
};

test("words of the model and the table are strings in the cell", async () => {
  const evil = '"]); fetch("https://evil.example"); (["';
  for (const kind of ["bar", "line", "area", "dot"] as const) {
    const cell = cellOf({ ...chart, kind, x: evil, y: evil, by: evil, title: evil });
    const code = cell.split("\n").slice(1, -1).join("\n");
    const called: string[] = [];
    const Plot = new Proxy(
      {},
      {
        get:
          (_, name) =>
          (...args: unknown[]) => [String(name), ...args],
      },
    );
    const FileAttachment = () => ({ csv: async () => [{ [evil]: 1 }] });
    const run = new Function("FileAttachment", "Plot", "width", "fetch", `return ${code}`);
    const drawn = await run(FileAttachment, Plot, 500, () => called.push("fetched"));
    expect(drawn[1]).toMatchObject({ title: evil, width: 500 });
    expect(called).toEqual([]);
  }
});

test("a person's own chart takes the place of the one it was made of", () => {
  const other = { ...chart, y: "note", title: "Other" };
  const charts = [chart, other].map((c) => ({ data: c.data, title: c.title, block: cellOf(c) }));
  const theirs = cellOf(other).replace("Other", "Mine");
  expect(notYours(charts, [theirs]).map((c) => c.title)).toEqual(['A "title"']);
  expect(notYours(charts, ["Some words."])).toHaveLength(2);
});

test("a column no chart draws any more goes from the copy, unless a person's code reads it", async () => {
  const files = new Map<string, string>();
  const folder: DataFolder = {
    rows: async () => rows,
    read: async (file) => files.get(file),
    save: async (file, text) => void files.set(file, text),
    remove: async (file) => void files.delete(file),
  };
  const head = () => files.get("data/a.csv")?.split("\n")[0];
  const state = emptyState();
  state.pages["p.md"] = { ...emptyPage(), charts: { drawn: [chart], dropped: [] } };
  files.set("p.md", `# The year\n\n${cellOf(chart)}\n*Data: [data/a.csv](../data/a.csv)*\n`);
  const all = ["room", "cost", "year"];
  await keepCopy(state, folder, "a.csv", all);
  await followTables(state, folder, ["p.md"]);
  expect(head()).toBe("room,cost");
  // a chart taken out and put back, and a page left with a link to the copy
  const other = { ...chart, y: "year" };
  state.pages["p.md"] = { ...emptyPage(), charts: { drawn: [chart, other], dropped: [] } };
  files.set("p.md", `${cellOf(chart)}\n\n${cellOf(other)}\n`);
  await followTables(state, folder, ["p.md"]);
  expect(head()).toBe("room,cost,year");
  files.set("p.md", "[The table](data/a.csv)\n");
  await followTables(state, folder, ["p.md"]);
  expect(head()).toBe("room,cost,year");
  // in a cell, in a sentence, or whole: how they read it is theirs
  for (const theirs of [
    '```sql\nselect max(year) from t -- FileAttachment("data/a.csv")\n```',
    'Latest: ${FileAttachment("data/a.csv").csv().then((t) => t.map(({ year: y }) => y))}',
    '```js\nInputs.table(FileAttachment("data/a.csv").csv())\n```',
    cellOf({ ...chart, y: "year" }),
    "```js\nFileAttachment('./data/a.csv').url()\n```",
  ])
    for (const file of ["p.md", "q.md"]) {
      files.set("p.md", cellOf(chart));
      files.delete("q.md");
      files.set(file, `${files.get(file) ?? ""}\n\n${theirs}\n`);
      await keepCopy(state, folder, "a.csv", all);
      await followTables(state, folder, ["p.md", "q.md"]);
      expect(head()).toBe("room,cost,year");
    }
});

test("a title is no code of the notebook", () => {
  expect(cellOf({ ...chart, title: "${fetch(1)}" })).not.toContain("${");
});

test("copies take no file of a person's, and go with their table and their charts", async () => {
  const files = new Map([["data/a.csv", "mine"]]);
  let table: typeof rows | undefined = rows;
  const folder: DataFolder = {
    rows: async () => table,
    read: async (file) => files.get(file),
    save: async (file, text) => void files.set(file, text),
    remove: async (file) => void files.delete(file),
  };
  const state = emptyState();
  expect(await keepCopy(state, folder, "src/a.csv", ["room", "cost"])).toBe("a-2.csv");
  expect(await keepCopy(state, folder, "src/a.csv", ["year"])).toBe("a-2.csv");
  expect(files.get("data/a-2.csv")).toBe("room,cost,year\nBath,1.5,2025\nHall,2,2026\n");
  files.set("page.md", "data/a-2.csv");
  await followTables(state, folder, ["page.md"]);
  expect(files.has("data/a-2.csv")).toBe(true);
  table = undefined;
  await followTables(state, folder, ["page.md"]);
  expect(files.get("data/a.csv")).toBe("mine");
  expect(files.has("data/a-2.csv")).toBe(false);
  expect(state.data).toEqual({});
});

test("a name that leads out of the copies' folder is not read from the state", () => {
  const data = {
    "../../secret.csv": { path: "a", columns: [] },
    "a.csv": { path: "a", columns: [] },
  };
  const state = readState(JSON.stringify({ ...emptyState(), data }));
  expect(Object.keys(state.data ?? {})).toEqual(["a.csv"]);
});
