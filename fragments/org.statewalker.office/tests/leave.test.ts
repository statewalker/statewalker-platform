// @vitest-environment jsdom
// The keyboard gets out of a Word document (statewalker-platform#927).

import { beforeEach, expect, test } from "vitest";
import { leaving } from "../client/leave.js";

const key = (key: string, shiftKey = false) => ({
  ...{ key, shiftKey },
  ...{ ctrlKey: false, altKey: false, metaKey: false },
});
let box: HTMLElement;
beforeEach(() => {
  document.body.innerHTML =
    '<button id="tool">Bold</button><div id="box"><textarea></textarea></div><button id="next">Files</button>';
  box = document.getElementById("box") as HTMLElement;
  box.querySelector("textarea")?.focus();
});

test("Escape, then Tab, leaves; a Tab alone is the document's", () => {
  const keys = leaving();
  expect(keys.key(key("Tab"), box)).toBe(false);
  keys.key(key("Escape"), box);
  expect(keys.key(key("Tab"), box)).toBe(true);
  expect(document.activeElement?.id).toBe("next");
  keys.key(key("Escape"), box);
  keys.key(key("Shift", true), box);
  expect(keys.key(key("Tab", true), box)).toBe(true);
  expect(document.activeElement?.id).toBe("tool");
  // something typed after Escape: it stays
  keys.key(key("Escape"), box);
  keys.key(key("a"), box);
  expect(keys.key(key("Tab"), box)).toBe(false);
});

test("walking through the page with Tab goes through it", () => {
  const keys = leaving();
  keys.came(true);
  expect(keys.key(key("Tab"), box)).toBe(true);
  expect(document.activeElement?.id).toBe("next");
  keys.came(true);
  keys.key(key("ArrowDown"), box);
  expect(keys.key(key("Tab"), box)).toBe(false);
});
