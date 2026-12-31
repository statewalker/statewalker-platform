// What a page is made of: the components, a choice's values, and problems in their place.

import { expect, test, vi } from "vitest";
import type { Block } from "../src/api.js";
import {
  type Answer,
  type Ask,
  QueryFailed,
  type Run,
  remembered,
  runPage,
  timed,
} from "../src/page.js";
import { sayer } from "../src/texts.js";

/** Rows of objects as an answer. */
const answer = (...rows: Record<string, unknown>[]): Answer => {
  const names = Object.keys(rows[0] ?? {});
  return {
    columns: names.map((name) => ({
      name,
      type: typeof rows[0]?.[name] === "number" ? "number" : "text",
    })),
    rows: rows.map((row) => names.map((name) => row[name] ?? null)),
    more: false,
  };
};
/** A page whose queries are the names of their answers, `$names` behind them. */
async function page(
  text: string,
  answers: Record<string, Answer | string>,
  more: Partial<Run> = {},
) {
  const asked: [string, object][] = [];
  const ask: Ask = async (sql, values) => {
    asked.push([sql, values]);
    const found = answers[sql.split(/\s/)[0] as string];
    if (typeof found === "string") throw new QueryFailed(found);
    return found ?? answer();
  };
  const blocks = await runPage(text, { ask, say: sayer(), ...more });
  return { blocks, asked, ask };
}
const only = (blocks: Block[]) => {
  expect(blocks).toHaveLength(1);
  return blocks[0] as Block;
};

test("titles, texts, numbers and links, from their own row or the rows after it", async () => {
  const { blocks } = await page("a; b; c; d; e; f; g", {
    a: answer({ component: "title", contents: "Cabin", level: 7 }),
    b: answer({ component: "text", title: "Notes", contents: "First." }),
    c: answer({ contents: "Second." }, { contents: "" }),
    d: answer({ component: "number", title: "Spent", value: 10.5, unit: "€" }),
    e: answer({ Component: "Number", Title: "Rooms" }),
    f: answer({ title: "Bath", value: null }, { title: "Roof", value: 2 }),
    g: answer({ component: "link", title: "Site", link: "https://example.org", contents: null }),
  });
  expect(blocks).toEqual([
    { type: "title", line: 1, text: "Cabin", level: 3 },
    { type: "text", line: 1, title: "Notes", paragraphs: ["First.", "Second."] },
    { type: "number", line: 1, numbers: [{ title: "Spent", value: 10.5, unit: "€" }] },
    {
      type: "number",
      line: 1,
      title: "Rooms",
      numbers: [
        { title: "Bath", value: null },
        { title: "Roof", value: 2 },
      ],
    },
    { type: "link", line: 1, links: [{ title: "Site", link: "https://example.org" }] },
  ]);
});

test("rows are a table, with a component above them or not, and one query may make several parts", async () => {
  const { blocks } = await page(
    "a;\nb;\nc;\nd",
    {
      a: answer({ city: "Oslo", n: 1 }),
      b: answer(
        { component: "title", contents: "Cities", city: null },
        { component: "table", contents: null, city: null },
        { component: null, contents: null, city: "Oslo" },
      ),
      c: answer({ component: "table", title: "Items" }),
      d: answer({ item: "Tap" }, { item: "Oven" }, { item: "Tiles" }),
    },
    { rows: 2 },
  );
  expect(blocks.map((b) => [b.type, b.line])).toEqual([
    ["table", 1],
    ["title", 2],
    ["table", 2],
    ["table", 4],
  ]);
  expect(blocks[0]).toMatchObject({ rows: [["Oslo", 1]], more: false });
  expect(blocks[2]).toMatchObject({ rows: [[null, "Oslo"]] });
  expect(blocks[3]).toMatchObject({ title: "Items", rows: [["Tap"], ["Oven"]], more: true });
});

test("rows that say nothing to the component above them are a table", async () => {
  const { blocks } = await page("a; b; c", {
    a: answer({ component: "number", title: "Spent", value: 1 }),
    b: answer({ city: "Oslo" }),
    c: answer({ value: 2 }),
  });
  expect(blocks.map((b) => b.type)).toEqual(["number", "table", "table"]);
});

test("a chart draws the columns it names, else the first along and the numbers beside it", async () => {
  const rows = answer({ month: "2026-01", spent: 5, planned: 6, room: "Bath" });
  const drawn = async (props: object) =>
    (await page("a; b", { a: answer({ component: "chart", ...props }), b: rows })).blocks;
  expect(only(await drawn({ title: "Spent", kind: "BAR" }))).toMatchObject({
    type: "chart",
    title: "Spent",
    kind: "bar",
    x: "month",
    y: ["spent", "planned"],
  });
  expect(only(await drawn({ x: "room", y: "planned, spent", stack: true }))).toMatchObject({
    x: "room",
    y: ["planned", "spent"],
    stack: true,
  });
  expect(only(await drawn({ by: "room" }))).toMatchObject({ y: ["spent"], by: "room" });
  // what can't be drawn says why, and is the table of its rows
  const [why, table] = await drawn({ y: "cost" });
  expect(why).toMatchObject({ type: "problem", message: expect.stringContaining("cost") });
  expect(table).toMatchObject({ type: "table", columns: rows.columns });
  expect(await drawn({ y: "room" })).toMatchObject([{ type: "problem" }, { type: "table" }]);
});

test("a choice is its first option, the one it names, or the one chosen, when it offers it", async () => {
  const options = answer({ value: 2025, label: "Last" }, { value: 2026, label: null });
  const chosen = async (first: unknown, wanted?: string) => {
    const { blocks, asked } = await page(
      "a; b; c $Year",
      { a: answer({ component: "choice", name: "year", value: first }), b: options },
      wanted === undefined ? {} : { chosen: { YEAR: wanted } },
    );
    const value = blocks[0]?.type === "choice" ? blocks[0].value : undefined;
    // with its own type, not as the text that was chosen
    expect(asked[2]).toEqual(["c $Year", { Year: value }]);
    return value;
  };
  expect(await chosen(null)).toBe(2025);
  expect(await chosen(2026)).toBe(2026);
  expect(await chosen(null, "2026")).toBe(2026);
  expect(await chosen(null, "1999")).toBe(2025);
  const { blocks } = await page("a; b", {
    a: answer({ component: "choice", name: "year", label: "Year" }),
    b: options,
  });
  expect(blocks).toEqual([
    {
      type: "choice",
      line: 1,
      name: "year",
      label: "Year",
      value: 2025,
      options: [
        { value: 2025, label: "Last" },
        { value: 2026, label: "2026" },
      ],
    },
  ]);
});

test("a query that fails says so in its place, at its line, and the rest is shown", async () => {
  const { blocks, asked } = await page("a;\n\nselect\n x;\nb;\nc $room;\nd; e;\nf $year; g;\nh", {
    a: answer({ component: "title", contents: "Cabin" }),
    select: 'Binder Error: no "x"\nCandidates: "y"\n\nLINE 2:  x\n         ^',
    b: "Out of time",
    d: answer({ component: "choice", name: "year" }),
    e: "no options",
    g: answer({ component: "map", title: "Where" }),
    h: answer({ component: "choice", name: "no name" }),
  });
  expect(blocks.map((b) => (b.type === "problem" ? [b.line, b.message] : b.type))).toEqual([
    "title",
    [4, 'Binder Error: no "x"\nCandidates: "y"'],
    [5, "Out of time"],
    [6, "No choice above this query gives a value for $room."],
    "choice",
    [7, "no options"],
    [8, "No choice above this query gives a value for $year."],
    [8, "There is no component “map”: title, text, number, choice, chart, table and link are."],
    [9, "A choice needs a name of letters, digits and _: 'room' as name"],
  ]);
  // what lacks a value is not asked
  expect(asked.map(([sql]) => sql)).not.toContain("c $room");
});

test("what is no query's fault ends the page", async () => {
  const ask = async () => {
    throw new Error("no engine");
  };
  await expect(runPage("a", { ask, say: sayer() })).rejects.toThrow("no engine");
});

test("a query whose values are the same keeps its answer", async () => {
  const answers = {
    a: answer({ component: "choice", name: "room" }),
    b: answer({ value: "Bath" }, { value: "Roof" }),
    c: answer({ n: 1 }),
    d: answer({ n: 2 }),
  };
  const { ask, asked } = await page("", answers);
  const kept = remembered(ask);
  const run = (room: string) =>
    runPage("a; b; c; d $room", { ask: kept, say: sayer(), chosen: { room } });
  await run("Bath");
  expect(asked).toHaveLength(4);
  await run("Roof");
  expect(asked.slice(4)).toEqual([["d $room", { room: "Roof" }]]);
});

test("the queries of a page share its time; one that comes after it is not run", async () => {
  vi.useFakeTimers();
  try {
    const given: number[] = [];
    const slow = async (_: string, __: object, seconds: number) => {
      given.push(seconds);
      vi.advanceTimersByTime(seconds * 1000);
      return answer({ n: 1 });
    };
    const say = sayer();
    const ask = timed(slow, { each: 20, total: 50, say });
    const blocks = await runPage("a; b; c; d; e", { say, ask });
    expect(given).toEqual([20, 20, 10]);
    expect(blocks.map((b) => b.type)).toEqual(["table", "table", "table", "problem", "problem"]);
    expect(blocks[3]).toMatchObject({ message: expect.stringContaining("50 s") });
  } finally {
    vi.useRealTimers();
  }
});
