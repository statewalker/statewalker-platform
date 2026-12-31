// @vitest-environment jsdom
// Which keys a text being written leaves to the menus.

import { expect, test } from "vitest";
import { typesNothing } from "../../src/shell/keys.js";

const press = (key: string, mods: KeyboardEventInit = {}) =>
  typesNothing(new KeyboardEvent("keydown", { key, altKey: true, ...mods }));

test("Alt and a letter, unless they type a sign", () => {
  expect(press("n")).toBe(true);
  expect(press("N", { shiftKey: true })).toBe(true);
  // a Mac's Alt+N and Alt+C; AltGr; a word's letter; a key of the text itself
  expect(press("Dead")).toBe(false);
  expect(press("ç")).toBe(false);
  expect(press("n", { ctrlKey: true })).toBe(false);
  expect(press("n", { altKey: false })).toBe(false);
  expect(press("ArrowLeft")).toBe(false);
});
