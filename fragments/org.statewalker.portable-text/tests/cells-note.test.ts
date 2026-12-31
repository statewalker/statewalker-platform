// What a note gives its cells (client/cells/note.ts): which blocks are cells, the tables by their
// headings, the properties by what they are.

import { cellOf, saidCell } from "@statewalker/system.files/cells";
import { expect, test } from "vitest";
import { givenBy, typed } from "../client/cells/note.js";
import { frontMatter, isProperties, readDocument } from "../client/document.js";

test("only a block marked as a cell is one", () => {
  expect(cellOf("js cell")).toEqual({ mode: "js", echo: false, hidden: false });
  expect(cellOf("TypeScript cell echo")).toEqual({ mode: "ts", echo: true, hidden: false });
  expect(cellOf("html cell")).toEqual({ mode: "html", echo: false, hidden: false });
  for (const language of [
    "",
    "js",
    "cell",
    "python cell",
    "js cells",
    "js title=cell",
    "js cell x",
  ])
    expect(cellOf(language), language).toBeUndefined();
});

test("a number is a number, the rest a text", () => {
  expect(["12,400", "1,234,567.5", "-3", "+.5", "2e3", " 7 "].map(typed)).toEqual([
    12400, 1234567.5, -3, 0.5, 2000, 7,
  ]);
  for (const text of ["", "1,2", "12,40", "2026-03-14", "0x10", "Infinity", "3 %", "-", "."])
    expect(typed(text)).toBe(text);
});

const NOTE = `---
title: The roof
grant: 2500
code: "007"
done: false
tags: [house, 2026]
links:
  architect: Ada
---

| a |
| - |
| 1 |

# Costs

| Item | Cost | |
| --- | --- | --- |
| **Slate** and [wood](x.md) | 12,400 | x |
| Gutters | | |

| b |
| - |
| 2 |

\`\`\`js cell
tables.Costs
\`\`\`

\`\`\`js
never
\`\`\`
`;

test("the tables by the heading above them, the properties by what they are, the cells", () => {
  const { blocks } = readDocument(NOTE);
  const { cells, values } = givenBy(blocks, frontMatter(blocks.find(isProperties)));
  expect(cells.map(({ mode, code }) => [mode, code])).toEqual([["js", "tables.Costs"]]);
  expect(values.tables).toEqual({
    Table: [{ a: 1 }],
    Costs: [
      { Item: "Slate and wood", Cost: 12400, "column 3": "x" },
      { Item: "Gutters", Cost: "", "column 3": "" },
    ],
    "Costs 2": [{ b: 2 }],
  });
  expect(values.properties).toEqual({
    title: "The roof",
    grant: 2500,
    code: "007",
    done: false,
    tags: ["house", 2026],
    links: "\n  architect: Ada",
  });
});

test("a heading or a key named as a part of every object is only a name", () => {
  const text = "---\n__proto__: 1\n---\n\n# constructor\n\n| __proto__ |\n| - |\n| 1 |\n";
  const { blocks } = readDocument(text);
  const { values } = givenBy(blocks, frontMatter(blocks.find(isProperties)));
  expect(Object.keys(values.tables)).toEqual(["constructor"]);
  expect(Object.keys(values.properties)).toEqual(["__proto__"]);
});

test("a cell is pinned or hidden by a word after it, its language staying as it is written", () => {
  expect(cellOf("js cell echo hidden")).toEqual({ mode: "js", echo: true, hidden: true });
  expect(saidCell("javascript cell", { echo: true })).toBe("javascript cell echo");
  expect(saidCell("ts cell echo", { echo: false, hidden: true })).toBe("ts cell hidden");
  expect(saidCell("js", { echo: true })).toBe("js");
});
