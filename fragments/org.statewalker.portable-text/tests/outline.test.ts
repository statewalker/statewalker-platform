// The headings the rich text editor lists in the page's Outline, from its blocks.

import { expect, test } from "vitest";
import { headingsOf } from "../client/client.js";
import { markdownToBlocks } from "../client/markdown.js";

test("a document's headings, with their words, levels and blocks", () => {
  const blocks = markdownToBlocks("# A *b* `c`\n\ntext\n\n### Deep\n\n- # not\n");
  const found = headingsOf(blocks);
  expect(found.slice(0, 2).map(({ level, label }) => [level, label])).toEqual([
    [1, "A b c"],
    [3, "Deep"],
  ]);
  expect(found[1]?.key).toBe(blocks[2]?._key);
});
