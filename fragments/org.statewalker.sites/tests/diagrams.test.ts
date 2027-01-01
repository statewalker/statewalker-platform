// The diagrams of a wiki of code: which part imports which, and the flow its sentences tell.

import { beforeEach, expect, test } from "vitest";
import { flowBlock, notTheirs } from "../src/diagrams.js";
import { setup } from "./app.js";
import { model, reset } from "./model.js";

beforeEach(reset);

const CODE = {
  "src/core/package.json": '{ "name": "@x/core" }',
  "src/core/sum.ts":
    "// The values are added by sumAll\nexport const sumAll = (all: number[]) => all.length;\n",
  "src/app/package.json": '{ "name": "@x/app" }',
  "src/app/main.ts":
    'import { sumAll } from "@x/core";\n\n// readLines passes values to sumAll and printTotal\nexport function readLines() {\n  return sumAll([]);\n}\nexport function printTotal() {}\n',
};
const CONTENTS = "---\nsources:\n  - src/**\n---\n# Code\n\n- [Values](values.md)\n";
const step = (from: string, to: string, does = "passes values to") => ({
  sentence: 1,
  from,
  to,
  does,
});

test("a page shows which parts import which, and the steps its sentences tell", async () => {
  const a = await setup(CONTENTS, CODE);
  const at = (user: string) => Number(/Sentence (\d): .*readLines passes/.exec(user)?.[1]);
  let sentence = 1;
  model.fails = (tool, user) => {
    if (tool === "flow") {
      sentence = at(user);
      model.flows.Values = [
        { ...step("readLines()", "`sumAll`"), sentence },
        { ...step("readLines", "printTotal"), sentence },
        // no name of the code; one its sentence does not speak of; more than it says
        { ...step("readLines", "summer"), sentence },
        { ...step("readLines", "@x/core"), sentence },
        { ...step("sumAll", "printTotal", "erases disks of"), sentence },
        { ...step("readLines", "sumAll"), sentence: 40 },
      ];
    }
    return false;
  };
  await a.site();
  const page = (await a.read("about/values.md")) ?? "";
  expect(page).toContain(
    '```mermaid\nflowchart LR\n  n1["@x/app"]\n  n2["@x/core"]\n  n1 --> n2\n```\n*An arrow leads from a part of the code to one it imports.*',
  );
  expect(page).toContain(
    '  n1["readLines"]\n  n2["sumAll"]\n  n3["printTotal"]\n  n1 -->|"passes values to"| n2\n  n1 -->|"passes values to"| n3\n```\n*Sources: [',
  );
  expect(page.match(/```mermaid/g)).toHaveLength(2);
  const report = (await a.read("about/verification.md")) ?? "";
  expect(report).toContain(
    "readLines → summer: passes values to  \n  “summer” is no name in the code.",
  );
  expect(report).toContain("Its sentence does not speak of “@x/core”.");
  expect(report).toContain("Nothing says erases");
  // written again: nothing changed, nothing asked
  model.asked = [];
  await a.site();
  expect(model.asked).toEqual([]);
  expect(await a.read("about/values.md")).toBe(page);
  // another import: the diagram follows, with no request
  await a.write("src/core/more.ts", 'import { readLines } from "../app/main.js";\n');
  await a.site();
  expect(model.asked.filter((x) => !/^(facts|place)/.test(x))).toEqual([]);
  expect(await a.read("about/values.md")).toContain("  n2 --> n1\n");
  // a person's own stands in its place
  const mine = page.replace("  n1 --> n2\n```", "  n1 ==> n2\n```");
  await a.write("about/values.md", mine);
  await a.site({ uri: "resource://notes/about/values.md", page: true });
  const after = (await a.read("about/values.md")) ?? "";
  expect(after).toContain("  n1 ==> n2\n");
  expect(after.match(/```mermaid/g)).toHaveLength(2);
}, 60_000);

test("files that are no code get none, and are asked for none", async () => {
  const a = await setup();
  await a.site();
  expect(await a.read("about/budget.md")).not.toContain("mermaid");
  expect(model.asked.some((x) => x.startsWith("flow"))).toBe(false);
}, 60_000);

test("words can't leave their label", () => {
  const block = flowBlock([
    { from: 'a"]; click b', to: "b", does: "x|y\n```\n$ {z}", facts: [] },
    { from: "b", to: "c", does: "", facts: [] },
  ]);
  expect(block.split("\n")).toHaveLength(8);
  expect(block).toContain('n1["a#34;]#59; click b"]');
  expect(block).toContain('n1 -->|"x|y $ z"| n2');
  expect(block).toContain("n2 --> n3");
  // nothing is left of what it does: no label, which Mermaid would not read
  expect(flowBlock([{ from: "a", to: "b", does: "{}`", facts: [] }])).toContain("  n1 --> n2\n");
  expect(notTheirs([{ block }], ["```js\nn2 --> n3\n```"])).toHaveLength(1);
  expect(notTheirs([{ block }], [block])).toHaveLength(0);
});
