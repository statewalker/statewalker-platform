// Searches that choose the files to read, and the kind of a file told by its first page
// (statewalker/statewalker-root#1271).

import { defineFragment, provide } from "@statewalker/core.sdk";
import { Meaning } from "@statewalker/fragment.search/api";
import { beforeAll, beforeEach, expect, test, vi } from "vitest";
import * as api from "../src/api.js";
import { readDefinition } from "../src/extract.js";
import { LIMITS } from "../src/fill.js";
import { atMost, sampleOf, scoresOf, searchesOf } from "../src/find.js";
import { BILLS, D, model, reset, start, withEngine } from "./app.js";

beforeAll(withEngine);
beforeEach(() => {
  reset();
  Object.assign(LIMITS, { listedMs: 0, testMs: 10_000 });
});

const compared: string[] = [];
/** Close in meaning is here what has the first word of the phrase. */
const meaning = defineFragment({
  id: "org.statewalker.extractions.tests",
  contributes: [
    provide(Meaning, {
      level: "workspace",
      create: () => ({
        model: async () => "words-1",
        closest: async (phrases, text) => {
          compared.push(text);
          return phrases.map((p) => (text.includes(p.split(" ")[0] as string) ? 0.5 : 0.1));
        },
      }),
    }),
  ],
});
const FIELDS = [
  { name: "supplier", type: "text" },
  { name: "agent", type: "text" },
];
const definition = (find: object, more: object = {}) => ({
  files: ["notes/in"],
  tables: { deals: { fields: FIELDS } },
  find,
  ...more,
});
/** Files that say who supplies; each of `agents` has an agent too, in those words. */
const deals = (count: number, agents: Record<number, string>) =>
  Object.fromEntries(
    Array.from({ length: count }, (_, i) => [
      `in/${String(i).padStart(2, "0")}.md`,
      `supplier: S${i}\n${agents[i] ? `\n${agents[i]}\n\nagent: A${i}\n` : ""}`,
    ]),
  );
const read = () => model.asked.map((a) => /supplier: (S\d+)/.exec(a.user)?.[1]).sort();

test("only the files that a search matches are read, and the others are told as not opened", async () => {
  const files = deals(8, { 1: "goes into an Escrow\naccount", 2: "kept by a trustee" });
  const d = definition({ patterns: ["escrow account"], sample: 0 });
  const { c, define, fill, sql, write } = await start(d, files);
  const before = await c.status({ definition: D });
  expect(before).toMatchObject({
    files: 1,
    find: { opened: 1, others: 7, untested: 0, sample: 0 },
  });
  expect(before.states).toEqual({ waiting: 1, "not opened": 7 });
  expect(before.incomplete).toHaveLength(1);
  expect((await fill()).error).toBeUndefined();
  expect(read()).toEqual(["S1"]);
  expect(await sql("select supplier, agent from deals")).toEqual([["S1", "A1"]]);
  expect(await sql("select count(*) from _files where state = 'not opened'")).toEqual([[7]]);
  // another search is tried on every file, and only what newly matches is read
  await define(definition({ patterns: ["escrow account", "trustee"], sample: 0 }));
  await fill();
  expect(read()).toEqual(["S1", "S2"]);
  const { find } = await c.status({ definition: D });
  expect(find?.searches).toEqual([
    { search: "escrow account", files: 1 },
    { search: "trustee", files: 1 },
  ]);
  // a file that changed is tested alone; what was read stays when nothing matches it any more
  await write("in/03.md", "supplier: S3\n\nthe trustee\n\nagent: A3\n");
  await define(definition({ patterns: ["trustee"], sample: 0 }));
  await fill();
  expect(read()).toEqual(["S1", "S2", "S3"]);
  expect(await sql("select agent from deals order by 1")).toEqual([["A1"], ["A2"], ["A3"]]);
});

test("a sample of the files left out tells what is missed", async () => {
  const files = deals(30, { 1: "escrow", 2: "trustee", 3: "trustee" });
  const d = definition({ fields: ["agent"], patterns: ["escrow"], sample: 29 });
  const { c, define, fill, sql } = await start(d, files);
  await fill();
  const { find } = await c.status({ definition: D });
  expect(find).toMatchObject({ opened: 1, others: 29, sample: 29, found: 2 });
  expect(find?.atMost).toBeCloseTo(2 / 29);
  expect(find?.foundIn).toHaveLength(2);
  // a field that the searches are not for is asked of every file
  await define(definition({ fields: ["agent"], patterns: ["nowhere"], sample: 5 }));
  expect(await sql("select count(*) from deals where supplier is not null")).toEqual([[30]]);
});

test("a field that was not looked for is told, beside those that were", async () => {
  const d = definition({ fields: ["deals.agent"], patterns: ["escrow"], sample: 0 });
  const { fill, sql } = await start(d, deals(3, { 1: "escrow" }));
  await fill();
  expect(read()).toEqual(["S0", "S1", "S2"]);
  expect(model.asked.filter((a) => JSON.stringify(a.schema).includes('"agent"'))).toHaveLength(1);
  expect(await sql("select state, problem from _files order by _file")).toEqual([
    ["not opened", "not looked for: deals.agent"],
    ["done", null],
    ["not opened", "not looked for: deals.agent"],
  ]);
});

test("by meaning: each text is compared once, and not at all without a model for it", async () => {
  const d = definition({ like: ["trustee keeps the money"], sample: 0 });
  const files = deals(4, { 2: "trustee" });
  const bare = await start(d, files);
  await expect(bare.c.run({ definition: D })).rejects.toMatchObject({ code: "no-meaning" });
  const { c, define, fill } = await start(d, files, { more: [meaning] });
  compared.length = 0;
  await fill();
  expect(read()).toEqual(["S2"]);
  await c.status({ definition: D });
  expect(compared).toHaveLength(4);
  // how close it has to be is no new comparison
  await define(definition({ like: ["trustee keeps the money"], near: 0.9, sample: 0 }));
  expect((await c.status({ definition: D })).find).toMatchObject({ opened: 0, others: 4 });
  expect(compared).toHaveLength(4);
});

test("a job goes on until every file is tested", async () => {
  Object.assign(LIMITS, { testMs: 0 });
  const d = definition({ patterns: ["escrow"], sample: 2 });
  const { c, ended } = await start(d, deals(6, { 5: "escrow" }));
  expect((await c.status({ definition: D })).find?.untested).toBe(5);
  const { job } = await c.run({ definition: D });
  expect((await ended(job)).error).toBeUndefined();
  expect(read()).toHaveLength(3);
});

test("of a file that is something else, only the first page is read, once", async () => {
  const files = { ...deals(3, {}), "in/letter.md": "# Letter\n\nsupplier: S9\n" };
  const { c, fill, sql, write } = await start(
    { files: ["notes/in"], only: "a deal, not a letter", tables: { deals: { fields: FIELDS } } },
    files,
  );
  model.kinds = (text) => !text.includes("# Letter");
  await fill();
  expect(model.asked.filter((a) => a.name === "kind")).toHaveLength(4);
  expect(model.asked.filter((a) => a.name === "tables")).toHaveLength(3);
  expect((await c.status({ definition: D })).states).toEqual({ done: 3, "other kind": 1 });
  expect(await sql("select count(*) from deals")).toEqual([[3]]);
  const asked = model.asked.length;
  await write("in/00.md", "supplier: S0 again\n");
  await fill();
  expect(model.asked).toHaveLength(asked + 2);
});

test("a kind that is asked for later is asked of what was read before, and the rows of others go", async () => {
  const { c, define, fill, sql } = await start(BILLS);
  await fill();
  model.kinds = (text) => !text.includes("Bolt");
  await define({ ...BILLS, only: "a bill of Acme" });
  expect(await c.status({ definition: D })).toMatchObject({ files: 2, states: { waiting: 2 } });
  const asked = model.asked.length;
  await fill();
  // the first pages alone
  expect(model.asked.slice(asked).map((a) => a.name)).toEqual(["kind", "kind"]);
  expect(await sql("select supplier from bills")).toEqual([["Acme"]]);
  expect((await c.status({ definition: D })).states).toEqual({ done: 1, "other kind": 1 });
});

test("many slow patterns on a long text let others work in between", async () => {
  const searches = searchesOf({
    patterns: Array.from({ length: 10 }, (_, i) => `[^.]*clause${i}`),
  });
  const pauses = vi.spyOn(globalThis, "setTimeout");
  try {
    const markdown = "a word ".repeat(6000);
    const scores = await scoresOf(
      searches,
      [{ title: "", markdown, place: {} }] as never,
      undefined,
    );
    expect(scores.every((s) => s === 0)).toBe(true);
    expect(pauses.mock.calls.length).toBeGreaterThan(40);
  } finally {
    pauses.mockRestore();
  }
});

test("what is wrong with searches is told at its place", () => {
  const wrong = (find: object) =>
    readDefinition(JSON.stringify({ ...BILLS, find })).problems?.map((p) => p.at);
  expect(wrong({ patterns: ["(a|b)c"] })).toEqual(["/find/patterns/0"]);
  expect(wrong({ patterns: ["a*b*"] })).toEqual(["/find/patterns/0"]);
  expect(wrong({ sample: 3 })).toEqual(["/find"]);
  // the rows of a table with "each" can't be told apart field by field
  expect(wrong({ fields: ["lines.item"], patterns: ["a"] })).toEqual(["/find/fields/0"]);
  expect(wrong({ fields: ["lines", "total", "bills.note"], patterns: ["a"] })).toBeUndefined();
});

test("how many are missed at most, and a sample that changes with the searches", () => {
  expect(atMost(0, 60, 1000)).toBeCloseTo(0.0487, 3);
  expect(atMost(3, 60, 1000)).toBeCloseTo(0.1242, 3);
  expect(atMost(1, 10, 10)).toBe(0.1);
  expect(atMost(0, 0, 10)).toBe(1);
  const texts = Array.from({ length: 200 }, (_, i) => `t${i}`);
  const draw = (pattern: string) => [
    ...sampleOf(texts, searchesOf({ patterns: [pattern] }), { sample: 20 }),
  ];
  expect(draw("a")).toEqual(draw("a"));
  expect(draw("a").filter((t) => draw("b").includes(t)).length).toBeLessThan(10);
  // one text more changes one of the sample at most
  const more = sampleOf([...texts, "t"], searchesOf({ patterns: ["a"] }), { sample: 20 });
  expect(draw("a").filter((t) => more.has(t)).length).toBeGreaterThanOrEqual(19);
  expect(api.STATES).toContain("not opened");
});
