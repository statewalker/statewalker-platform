// Which key press is a tool's key (client/tools.tsx).
import { expect, test } from "vitest";
import { isKey } from "../client/tools.js";

const press = (key: string, code: string, more = {}) => ({
  key,
  code,
  ctrlKey: true,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...more,
});

test("a letter is the one typed, and its place only where none is typed there", () => {
  expect(isKey("Ctrl+I", press("i", "KeyG"))).toBe(true);
  // Copy and Cut on Dvorak
  expect(isKey("Ctrl+I", press("c", "KeyI"))).toBe(false);
  expect(isKey("Ctrl+B", press("x", "KeyB"))).toBe(false);
  // a Russian keyboard
  expect(isKey("Ctrl+B", press("и", "KeyB"))).toBe(true);
  expect(isKey("Ctrl+Alt+1", press("¡", "Digit1", { altKey: true }))).toBe(true);
});
