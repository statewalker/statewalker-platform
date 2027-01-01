// A note's properties as the page's Properties panel has them: a change writes the lines it is about,
// and leaves the others as they are spelled.

import { expect, test } from "vitest";
import { pageProperties } from "../client/page-properties.js";

const FRONT = "---\ntitle: 'A plan'\ntags: [one, \"two\"]\ndone: false\nmore:\n  a: 1\n---";
const shown = (reading = false) => {
  const written: string[] = [];
  const told = pageProperties(FRONT, reading, (m) => written.push(m));
  const field = (id: string) => told?.fields.find((f) => f.id === id);
  return { told, field, last: () => written.at(-1) };
};

test("each line is a field of its kind, and a change is written to it alone", () => {
  const { told, field, last } = shown();
  expect(told?.fields.map((f) => [f.id, f.value?.type ?? f.pressed])).toEqual([
    ["title", "text"],
    ["tags", "list"],
    ["done", false],
    ["more", "text"],
  ]);
  const title = field("title")?.value;
  if (title?.type === "text") title.set?.("Plans");
  expect(last()).toBe(FRONT.replace("A plan", "Plans"));
  const tags = field("tags")?.value;
  if (tags?.type === "list") tags.set(["two", "three"]);
  expect(last()).toBe(FRONT.replace('[one, "two"]', '["two", three]'));
  field("done")?.run?.();
  expect(last()).toBe(FRONT.replace("false", "true"));
  told?.remove?.("done");
  expect(last()).toBe(FRONT.replace("done: false\n", ""));
  told?.add?.("author");
  expect(last()).toBe(FRONT.replace(/---$/, "author:\n---"));
});

test("nothing is changed in a note that is only read, and no list of names has no fields", () => {
  const { told } = shown(true);
  expect([told?.add, told?.remove]).toEqual([undefined, undefined]);
  expect(told?.fields.every((f) => f.enabled === false)).toBe(true);
  expect(pageProperties("---\n- a\n---", false, () => undefined)).toBeUndefined();
  expect(pageProperties("", false, () => undefined)?.fields).toEqual([]);
});
