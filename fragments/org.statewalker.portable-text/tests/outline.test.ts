// The headings the rich text editor lists in the page's Outline, from its blocks: the one the
// cursor is under, and going to one.

import type { DocumentOutline } from "@statewalker/core.sdk/client";
import { expect, test, vi } from "vitest";
import { publishOutline } from "../client/client.js";
import { headingsOf } from "../client/document.js";
import { markdownToBlocks } from "../client/markdown.js";

const blocks = markdownToBlocks("intro\n\n# A *b* `c`\n\ntext\n\n### Deep\n\n- # not\n");

/** The outline published with the cursor in block `at`, and what the editor is then told. */
function published(at?: number) {
  const send = vi.fn();
  const scrolled = vi.fn();
  const selection = at === undefined ? null : { focus: { path: [{ _key: blocks[at]?._key }] } };
  const outline = vi.fn<(o: DocumentOutline) => void>();
  publishOutline(
    {
      getSnapshot: () => ({ context: { value: blocks, selection } }),
      send,
      dom: { getStartBlockElement: () => ({ scrollIntoView: scrolled }) },
    } as never,
    { outline } as never,
  );
  return { send, scrolled, outline: outline.mock.lastCall?.[0] as DocumentOutline };
}

test("a document's headings, with their words, levels and blocks", () => {
  const found = headingsOf(blocks);
  expect(found.slice(0, 2).map(({ level, label }) => [level, label])).toEqual([
    [1, "A b c"],
    [3, "Deep"],
  ]);
  expect(found[1]?.key).toBe(blocks[3]?._key);
});

test("the active heading is the last one above the cursor", () => {
  const [a] = published().outline.entries;
  const deep = a?.children?.[0]?.id;
  expect(deep).toBeTruthy();
  expect(published().outline.active).toBeUndefined();
  expect(published(0).outline.active).toBeUndefined();
  expect(published(2).outline.active).toBe(a?.id);
  expect(published(3).outline.active).toBe(deep);
});

test("going to a heading selects its start, takes the focus and shows it", () => {
  vi.stubGlobal("requestAnimationFrame", (f: () => void) => f());
  const { send, scrolled, outline } = published();
  outline.go(outline.entries[0]?.children?.[0]?.id ?? "");
  const block = blocks[3] as { _key: string; children: { _key: string }[] };
  expect(send.mock.calls.map(([e]) => e.type)).toEqual(["focus", "select"]);
  expect(send.mock.lastCall?.[0].at.anchor).toEqual({
    path: [{ _key: block._key }, "children", { _key: block.children[0]?._key }],
    offset: 0,
  });
  expect(scrolled).toHaveBeenCalled();
  vi.unstubAllGlobals();
});
