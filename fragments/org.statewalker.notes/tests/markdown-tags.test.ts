// The tags of a Markdown text (src/markdown-tags.ts): which are read, on which line, and that a text
// made to be slow is not.

import { expect, test } from "vitest";
import { tagsIn } from "../src/markdown-tags.js";

const tags = (text: string) => [...tagsIn(text)].map((t) => `${t.line} ${t.tag}`);

test("tags among the words, nested ones and those of any script", () => {
  expect(
    tags("# Roof #work\n\nA #roof/slate, (#todo) and *#Été*; #заметка\n\n- #a-b #x_1\n"),
  ).toEqual(["0 work", "2 roof/slate", "2 todo", "2 Été", "2 заметка", "4 a-b", "4 x_1"]);
  expect(tags("#roof/ #/slate// #done-")).toEqual(["0 roof", "0 slate", "0 done"]);
});

test("what only looks like a tag is none", () => {
  expect(tags("# Heading\n#42 a#b \\#no ## ab `#code` [x](a.md#part) [[Lamp#Glass]]\n")).toEqual(
    [],
  );
  expect(tags("https://a.b/#frag\n\n```\n#fenced\n```\n\n    #indented\n")).toEqual([]);
  expect(tags(`#${"a".repeat(101)}`)).toEqual([]);
});

test("the properties' tags, in each of their forms", () => {
  expect(tags("---\ntitle: x\ntags: [roof, 'work/site', 12]\n---\n#body\n")).toEqual([
    "2 roof",
    "2 work/site",
    "4 body",
  ]);
  expect(tags("---\ntags: a, b\n---\n")).toEqual(["1 a", "1 b"]);
  expect(tags("---\ntags:\n  - a\n  - '#b'\nother:\n  - c\n---\n")).toEqual(["2 a", "3 b"]);
  expect(tags("---\ntags: a\nno end\n")).toEqual([]);
});

test("a long text is read in the time its length asks for", () => {
  const started = performance.now();
  for (const piece of ["#", "`", "[#", "#a", "](#", "`#a ", "#a/"])
    for (const _ of tagsIn(piece.repeat(200_000 / piece.length)));
  for (const _ of tagsIn("#a\n".repeat(100_000)));
  // dashes that end nothing, in the text and in the properties; many links before many tags
  const dashes = `${"-".repeat(200_000)}a`;
  expect(tags(`#${dashes}`)).toEqual([]);
  expect(tags(`---\ntags: ${dashes}\n---\n`)).toEqual([]);
  for (const _ of tagsIn("[a](b) ".repeat(50_000) + "#a ".repeat(100_000)));
  expect(performance.now() - started).toBeLessThan(5000);
});
