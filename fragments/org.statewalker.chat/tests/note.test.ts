// An answer kept as a note has its sources, numbered, with their words (statewalker-platform#1167).

import { expect, test } from "vitest";
import { noteOf } from "../client/note.js";

const ROOF = "resource://notes/roof%20offer.docx";
const blocks: Record<string, string> = {
  "what-we-do":
    "Scaffolding stands for a week. We replace the two soft beams and lay new shingles.",
};
const run = async (_: string, { key }: { uri: string; key: string } & object) => {
  if (!blocks[key]) throw new Error("gone");
  return { block: { text: blocks[key] } };
};

test("sources once each, in their order, with the words the answer rests on", async () => {
  const text = `The beams are replaced [What we do](${ROOF}#what-we-do). It costs 9,000 [Price](${ROOF}#price).
Shingles are new [What we do](${ROOF}#what-we-do).`;
  expect(await noteOf(text, run as never, "Quellen")).toBe(`${text}

**Quellen**

1. [What we do](${ROOF}#what-we-do): “We replace the two soft beams and lay new shingles.”
2. [Price](${ROOF}#price)
`);
});

test("an answer without sources is kept as it is", async () => {
  const text = "See [the site](https://example.org#a) and ![a picture](resource://notes/a.png#b).";
  expect(await noteOf(text, run as never, "Sources")).toBe(text);
});
