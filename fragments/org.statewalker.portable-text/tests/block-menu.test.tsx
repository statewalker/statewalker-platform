// @vitest-environment jsdom
// The tools of a block: behind its handle, the marks of its words among them. Nothing stands over
// the words by itself.

import { act, fireEvent, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { opened } from "./opened.js";

const point = (block: { _key: string; children?: unknown }, offset: number) => ({
  path: [
    { _key: block._key },
    "children",
    { _key: (block.children as { _key: string }[])[0]?._key as string },
  ],
  offset,
});
const openMenu = async (page: HTMLElement, at: number) => {
  const handle = page.querySelectorAll("[data-block-menu]")[at] as HTMLElement;
  await act(async () => void fireEvent.click(handle));
  return screen.getByRole("menu", { name: "Block" });
};
const press = (name: string) =>
  act(async () => void fireEvent.click(screen.getByRole("menuitemcheckbox", { name })));

test("selected words get their mark from the handle's menu, with no bar over them", async () => {
  const note = await opened("one two\n\nthree\n");
  const [first] = note.value() as never as [{ _key: string }];
  await note.send({ type: "select", at: { anchor: point(first, 4), focus: point(first, 7) } });
  expect(screen.queryByRole("toolbar")).toBeNull();
  await openMenu(note.page, 0);
  await press("Bold");
  expect(screen.queryByRole("menu")).toBeNull();
  await note.becomes("one **two**\n\nthree\n");
});

test("with nothing selected in the block, the mark is for all of it", async () => {
  const note = await opened("one two\n\nthree\n");
  await openMenu(note.page, 1);
  await press("Italic");
  await note.becomes("one two\n\n_three_\n");
});

test("where there is no room for a handle, the block's tools are behind one among the others", async () => {
  const listeners = { addEventListener: vi.fn(), removeEventListener: vi.fn() };
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("coarse"),
    ...listeners,
  }));
  try {
    const note = await opened("one two\n\nthree\n");
    const [, second] = note.value() as never as [unknown, { _key: string }];
    const at = point(second, 2);
    await note.send({ type: "select", at: { anchor: at, focus: at } });
    vi.spyOn(document, "getSelection").mockReturnValue({
      anchorNode: screen.getByText("three").firstChild,
    } as unknown as Selection);
    await act(async () => note.tool("of-paragraph")?.run?.());
    expect(screen.getByRole("menu", { name: "Block" })).toBeTruthy();
    await press("Italic");
    await note.becomes("one two\n\n_three_\n");
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

test.each([0, 1, 2])(
  "selected blocks become one in the note's order, from handle %i",
  async (at) => {
    const note = await opened("one\n\ntwo\n\nthree\n");
    const [first, , last] = note.value() as never as [{ _key: string }, unknown, { _key: string }];
    await note.send({ type: "select", at: { anchor: point(first, 0), focus: point(last, 5) } });
    const menu = await openMenu(note.page, at);
    await act(async () => void fireEvent.click(within(menu).getByText("Code Block")));
    await note.becomes("```\none\ntwo\nthree\n```\n");
  },
);
