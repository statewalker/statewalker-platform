// The fragment's contract as a package: its ids, its Workflow and steps (running jobs store their
// names), its commands; the folders of a project; and which parts of a long text are read.

import { fragmentPackage } from "@statewalker/core.host.node/testing";
import { contractProblems } from "@statewalker/core.sdk";
import type { DocumentPiece } from "@statewalker/fragment.build/api";
import type { ModelStep } from "@statewalker/system.agents/api";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import { collectionKey, foldersOf, partsOf, type TextFile, treeOf } from "../src/tree.js";
import { chosenOf, describeFile, describeSet, PIECES, plainLine, REQUESTS } from "../src/write.js";

test("the fragment is its api's ID, its summaries made by its Workflow's steps", async () => {
  const fragment = await fragmentPackage(new URL("..", import.meta.url));
  expect(fragment.id).toBe(api.ID);
  expect(fragment.bindings?.workflows?.map((w) => w.name)).toEqual(["make"]);
  expect(Object.keys(fragment.steps ?? {}).sort()).toEqual(["finish", "make"]);
  expect(contractProblems(api)).toEqual([]);
});

const files = (paths: string[]) => paths.map((path) => ({ path, hash: `h-${path}`, pieces: 1 }));

test("a folder's summary is of exactly the files it holds; one that holds little has none", () => {
  const tree = treeOf(files(["a/b/1.md", "a/b/2.md", "a/b/3.md", "a/c/4.md", "5.md"]));
  expect(foldersOf(tree).map((f) => f.path)).toEqual(["a/b", "a", ""]);
  expect(partsOf(tree).map((p) => p.path)).toEqual(["a/", "5.md"]);
  // of a folder without a summary, what it holds
  expect(partsOf(tree.folders[0] as typeof tree).map((p) => p.path)).toEqual(["b/", "c/4.md"]);
  const less = treeOf(files(["a/b/1.md", "a/b/2.md", "a/b/3.md", "5.md"]));
  expect(less.key).not.toBe(tree.key);
  expect(treeOf(files(["a/b/3.md", "a/b/2.md", "5.md", "a/b/1.md"])).key).toBe(less.key);
  expect(foldersOf(treeOf(files(["a/b/c/1.md", "a/b/c/2.md", "a/b/c/3.md"])))).toHaveLength(1);
  const [one, two] = files(["x", "y"]) as [TextFile, TextFile];
  expect(collectionKey([one])).toBeUndefined();
  expect(collectionKey([one, two])).toBe(collectionKey([two, one]));
  // not the key of those kept before they had questions
  expect(collectionKey([one, two])).toMatch(/^collection-questions\//);
});

const piece = (text: string): DocumentPiece => ({
  section: "",
  part: 0,
  title: "",
  place: {},
  text,
});
/** A model that says how much it read. */
const reader = () => {
  const asked: string[] = [];
  return {
    asked,
    ready: async () => true,
    step: async ({ messages }: ModelStep) => {
      const text = messages.find((m) => m.role === "user")?.text ?? "";
      asked.push(text);
      return { toolCalls: [{ name: "d", args: {} }], text: `{"summary":"s${asked.length}\\n x"}` };
    },
  };
};

test("a long text is read in parts; of a very long one, pieces from all over it", async () => {
  const most = PIECES * REQUESTS;
  expect(chosenOf(3)).toEqual([0, 1, 2]);
  const some = chosenOf(1000);
  expect([some.length, some[0], some.at(-1), new Set(some).size]).toEqual([most, 0, 999, most]);
  const model = reader();
  const texts = Array.from({ length: 1000 }, (_, i) => piece(`piece ${i} ${"x".repeat(500)}`));
  expect(await describeFile(model, texts)).toEqual({
    text: `s${REQUESTS + 1} x`,
    topics: [],
    partly: true,
  });
  expect(model.asked).toHaveLength(REQUESTS + 1);
  expect(model.asked.at(-1)).toContain("Part 6\n<file>\ns6 x");
  const short = await describeFile(model, [piece("Milk and\nbread")]);
  expect(short).toEqual({ text: "Milk and bread", topics: [], own: true });
  // as words, without the marks of Markdown
  const table = "# Offers\n\n| Offer | Euros |\n| --- | --- |\n| A | 9200 |\n\n- by *post*\n";
  expect(plainLine(table)).toBe("Offers Offer, Euros A, 9200 by *post*");
  expect(plainLine("```md\n# Milk\n```")).toBe("Milk");
});

test("of a large set each has its share, and the last ones are only named", async () => {
  const model = reader();
  const parts = Array.from({ length: 1000 }, (_, i) => ({ path: `f${i}`, text: "y".repeat(500) }));
  await describeSet(model, parts);
  const [asked = ""] = model.asked;
  expect(asked.length).toBeLessThan(45_000);
  expect(asked).toContain('<file path="f299">');
  expect(asked).not.toContain('<file path="f300">');
  expect(asked).toContain("not described: f300, f301");
});
