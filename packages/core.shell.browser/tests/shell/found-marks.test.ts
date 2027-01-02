// The marks over a text drawn in the page (core.sdk/client's `FoundMarks`): the browser's own, so
// that the elements stay as they are.

import {
  FOUND_HIGHLIGHT,
  FOUND_NEAREST_HIGHLIGHT,
  FoundMarks,
  movedOn,
  rangeBetween,
} from "@statewalker/core.sdk/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const marks = new Map<string, Set<Range>>();
beforeEach(() => {
  marks.clear();
  vi.stubGlobal("CSS", { ...globalThis.CSS, highlights: marks });
  vi.stubGlobal("Highlight", Set);
  Range.prototype.getBoundingClientRect ??= () => new DOMRect();
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});
const marked = (name = FOUND_HIGHLIGHT) => [...(marks.get(name) ?? [])].map(String);
const nearest = () => marked(FOUND_NEAREST_HIGHLIGHT);

const drawn = (html: string) => {
  const root = document.createElement("div");
  root.innerHTML = html;
  document.body.append(root);
  return root;
};
const found = { pattern: "lamps?", flags: "iu", near: "a lamp in the harbour" };

it("marks the matches of a section, words cut by elements too, and no element changes", async () => {
  const html =
    "<h2>Lamp</h2><p>A <b>la</b>mp.</p><p>A lamp in the<br>harbour</p><h2>More</h2><p>lamps</p>";
  const root = drawn(html);
  const [first, next] = root.querySelectorAll("h2");
  const made = new FoundMarks(root);
  made.show(found, () => rangeBetween(root, first, next));
  await vi.waitFor(() => expect(nearest()).toEqual(["lamp"]));
  expect(marked()).toEqual(["Lamp", "lamp"]);
  expect(root.innerHTML).toBe(html);
  made.clear();
  expect([...marked(), ...nearest()]).toEqual([]);
});

it("leaves out what is beside the text", async () => {
  const root = drawn("<p><span data-aside>0:16</span><span>at 16</span></p>");
  const made = new FoundMarks(root);
  made.show({ pattern: "16" });
  await vi.waitFor(() => expect(nearest()).toEqual(["16"]));
  expect(marked()).toEqual([]);
  made.clear();
});

it("does not read across blocks, and follows a text drawn anew", async () => {
  const root = drawn("<p>la</p><p>mp</p>");
  const made = new FoundMarks(root);
  made.show(found);
  await new Promise((done) => setTimeout(done, 60));
  expect(nearest()).toEqual([]);
  root.innerHTML = "<p>the lamps</p>";
  await vi.waitFor(() => expect(nearest()).toEqual(["lamps"]));
  made.clear();
});

it("goes as the reader moves on: a press, a key typed, Escape; not by other keys", async () => {
  const root = drawn("<p>lamp</p>");
  const made = new FoundMarks(root);
  const over: (() => void)[] = [
    () => root.firstElementChild?.dispatchEvent(new Event("pointerdown", { bubbles: true })),
    () => root.dispatchEvent(new Event("beforeinput")),
    () =>
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
    movedOn, // the outline, a thumbnail, the page number
  ];
  for (const moveOn of over) {
    made.show(found);
    await vi.waitFor(() => expect(nearest()).toEqual(["lamp"]));
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(nearest()).toEqual(["lamp"]);
    moveOn();
    expect(nearest()).toEqual([]);
  }
});

it("shows the place all the same in a browser without such marks", async () => {
  vi.stubGlobal("CSS", {});
  const root = drawn("<p>lamp</p>");
  const made = new FoundMarks(root);
  made.show(found);
  await new Promise((done) => setTimeout(done, 60));
  made.clear();
});
