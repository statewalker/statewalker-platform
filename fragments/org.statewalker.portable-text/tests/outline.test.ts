// The headings the rich text editor lists in the page's Outline, from its blocks: the one the
// cursor is under, and going to one.

import type { DocumentOutline, GoToPlace } from "@statewalker/core.sdk/client";
import { expect, test, vi } from "vitest";
import { publishOutline } from "../client/client.js";
import { headingsOf } from "../client/document.js";
import { markdownToBlocks } from "../client/markdown.js";

const blocks = markdownToBlocks(
  "intro\n\n# A *b* `c`\n\ntext\n\n### Deep\n\n- # not\n\n## See [the guide](guide.md)\n",
);

/** The outline published with the cursor in block `at`, and what the editor is then told. */
function published(at?: number) {
  const send = vi.fn();
  const scrolled = vi.fn();
  const selection = at === undefined ? null : { focus: { path: [{ _key: blocks[at]?._key }] } };
  const outline = vi.fn<(o: DocumentOutline) => void>();
  const places = vi.fn<(go: GoToPlace) => void>();
  const mark = vi.fn();
  const toLine = vi.fn();
  publishOutline(
    {
      getSnapshot: () => ({ context: { value: blocks, selection } }),
      send,
      dom: { getStartBlockElement: () => ({ scrollIntoView: scrolled }) },
    } as never,
    { outline, places } as never,
    toLine,
    mark,
  );
  return {
    send,
    scrolled,
    mark,
    toLine,
    outline: outline.mock.lastCall?.[0] as DocumentOutline,
    goTo: places.mock.lastCall?.[0] as GoToPlace,
  };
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

test("goes to a section by its key, to the top for what is before the first, else nowhere", () => {
  vi.stubGlobal("requestAnimationFrame", (f: () => void) => f());
  const { send, goTo } = published();
  const at = () => send.mock.lastCall?.[0].at?.anchor.path[0]._key;
  goTo({ section: "deep" });
  expect(at()).toBe(blocks[3]?._key);
  goTo({ section: "see-the-guideguidemd" });
  expect(at()).toBe(blocks.at(-1)?._key);
  goTo({ section: "" });
  expect(at()).toBe(blocks[0]?._key);
  send.mockClear();
  goTo({ section: "gone" });
  goTo({ page: 2 });
  expect(send).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

test("what was found is marked up to the next heading; a section that is gone has no marks", () => {
  vi.stubGlobal("requestAnimationFrame", (f: () => void) => f());
  const { goTo, mark, toLine, send } = published();
  const found = { pattern: "text" };
  const [first, deep] = [blocks[1]?._key, blocks[3]?._key];
  goTo({ section: "", found });
  expect(mark).toHaveBeenLastCalledWith(found, undefined, first);
  goTo({ section: "deep", found });
  expect(mark).toHaveBeenLastCalledWith(found, deep, headingsOf(blocks)[2]?.key);
  goTo({ startLine: 5, found });
  expect(toLine).toHaveBeenLastCalledWith(5, found);
  send.mockClear();
  goTo({ section: "gone", startLine: 5, found });
  expect(mark).toHaveBeenLastCalledWith(undefined);
  expect(toLine).toHaveBeenLastCalledWith(5);
  expect(send).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
