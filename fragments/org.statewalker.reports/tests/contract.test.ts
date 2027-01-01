// The fragment's contract as a package: its ids, its Workflow and steps (running jobs store their
// names), its commands; how much of the documents is read; and what is written of a draft.

import { fragmentPackage } from "@statewalker/core.host.node/testing";
import { contractProblems } from "@statewalker/core.sdk";
import type { Fact } from "@statewalker/fragment.sites/checked";
import { Marked } from "marked";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import { batchesOf, LIMITS } from "../src/make.js";
import { textFor } from "../src/office.js";
import { madeOf, pageOf } from "../src/page.js";
import { SHIPPED } from "../src/recipes.js";
import { bodyOf, type Draft, draftOf } from "../src/shapes.js";

const fragment = await fragmentPackage(new URL("..", import.meta.url));

test("the fragment is its api's ID, its reports made by its Workflow's steps", () => {
  expect(fragment.id).toBe(api.ID);
  expect(fragment.bindings?.workflows?.map((w) => w.name)).toEqual(["make"]);
  expect(Object.keys(fragment.steps ?? {}).sort()).toEqual([
    "begin",
    "check",
    "read",
    "save",
    "write",
  ]);
  expect(contractProblems(api)).toEqual([]);
  expect(new Set(SHIPPED.map((r) => r.shape))).toEqual(new Set(api.SHAPES));
});

test("the passages are read in requests of a size; with too much, each document gives its share", () => {
  const k = LIMITS.letters / 4;
  expect(batchesOf([[k, k], [], [k, k, k]])).toEqual({
    batches: [
      [
        { document: 0, from: 0, to: 2 },
        { document: 2, from: 0, to: 2 },
      ],
      [{ document: 2, from: 2, to: 3 }],
    ],
    cut: 0,
  });
  // one small document, and two that are each larger than all that is read
  const large = Array.from({ length: LIMITS.batches * 5 }, () => k);
  const { batches, cut } = batchesOf([large, [k], large]);
  expect(cut).toBe(2);
  expect(batches.length).toBe(LIMITS.batches);
  const read = [0, 1, 2].map((d) =>
    batches.flat().reduce((n, b) => n + (b.document === d ? b.to - b.from : 0), 0),
  );
  expect(read[1]).toBe(1);
  expect(read[0]).toBe(read[2]);
});

const fact = (quote: string): Fact => ({
  id: quote,
  statement: quote,
  quote,
  path: "notes/a.md",
  section: "",
  place: {},
});
const body = (draft: Draft, failed: number[] = draft.failed.map((f) => f.unit)) =>
  bodyOf("T", draft, new Set(failed), () => "", {
    answers: "Answers",
    sources: "Sources",
    leftOut: "left out",
  });

test("a cell a spreadsheet would run is text; a number is not", () => {
  const facts = [fact('=1+1 -5 a, "b"')];
  const cells = ["=1+1", "-5", 'a, "b"'].map((text) => ({ text, facts: [1] }));
  expect(body(draftOf("table", { columns: ["A", "B", "C"], rows: [cells] }, facts), []).csv).toBe(
    'A,B,C\r\n\'=1+1,-5,"a, ""b"""\r\n',
  );
});

test("a cell's number may stand in its document's heading; a total names what it is made of", () => {
  const facts = [
    { ...fact("The price is 200 euros, the scaffolding 50."), heads: ["Offer of 3 May"] },
  ];
  const cells = [
    { text: "Offer", facts: [1] },
    { text: "3 May", facts: [1] },
    { text: "250", facts: [1], computed: { op: "sum", of: ["200", "50"], result: "250" } },
    { text: "260", facts: [1] },
  ];
  const draft = draftOf("table", { columns: ["Who", "Date", "All", "Tax"], rows: [cells] }, facts);
  expect(draft.failed).toEqual([{ unit: 3, reason: "260 does not stand in its sources." }]);
  const { body: page, csv } = body(draft);
  expect(page).toContain("| Offer | 3 May | 250 | *left out* |");
  expect(csv).toBe("Who,Date,All,Tax\r\nOffer,3 May,250,\r\n");
});

test("what is under a node left out stands in its place; no words end the diagram", () => {
  const nodes = ["a", "b", 'c"] end'].map((text, i) => ({ text, parent: i, facts: [1] }));
  const draft = draftOf("map", { nodes }, [fact("a b c")]);
  expect(body(draft, [1]).body).toBe(
    '```mermaid\nmindmap\n  root(("T"))\n    n0["a"]\n      n2["c ] end"]\n```\n\n- a\n  - c"\\] end',
  );
});

test("what the model writes is text: no link, no image, no HTML", () => {
  const said = "![x](https://example.com/a) <img src=x> **b**";
  const sections = [{ title: said, paragraphs: [{ statements: [{ text: said, facts: [1] }] }] }];
  const { body: page } = body(draftOf("text", { sections }, [fact("x")]), []);
  expect(page).not.toMatch(/(?<!\\)[[<*]/);
});

test("an Office file has the numbers of the sources without their addresses, and no diagram", () => {
  const page =
    '# M\n\n```mermaid\nmindmap\n  root(("M"))\n```\n\n- a [1](../b.pdf#page-2 "x \\"y\\" (z)") [2](resource://o/a%20b.md "q")\n- [2026](https://a.example)\n';
  expect(textFor(page, "docx")).toBe("# M\n\n- a \\[1\\] \\[2\\]\n- [2026](https://a.example)\n");
  expect(textFor(page, "xlsx")).toContain("- a\n");
});

test("a report says what it was made of on a line of its own, whatever its words are", () => {
  const made = {
    title: 'A (b) "c" \\ )',
    recipe: "summary",
    collection: "resource://notes/collections/a (1).collection.json",
    about: "(x",
    made: "2026-12-30T12:00:00.000Z",
    sources: "s",
  };
  const paragraphs = [{ statements: [{ text: "x", facts: [1] }] }];
  const facts = [fact("x")];
  const page = pageOf({
    made,
    draft: draftOf("text", { sections: [{ title: "", paragraphs }] }, facts),
    failed: new Map(),
    facts,
    addresses: new Map([["notes/a.md", "resource://other/a b.md"]]),
    at: { project: "resource://notes", folder: "reports" },
    notes: [],
    say: (key) => key,
  });
  const text = page?.text ?? "";
  expect(text).toContain('x [1](resource://other/a%20b.md "x")');
  expect(new Marked().parse(text)).not.toContain("report");
  expect(madeOf(text)).toMatchObject({ ...made, edited: false });
  expect(madeOf(`${text}More.\n`)?.edited).toBe(true);
  expect(madeOf("# A page\n")).toBeUndefined();
});
