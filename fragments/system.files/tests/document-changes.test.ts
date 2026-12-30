import { expect, test } from "vitest";
import { changeLines } from "../src/documents.js";

test("a change is shown by its lines before and after, with the words around it", () => {
  const long = "word ".repeat(200);
  const text = changeLines("resource://notes/a.docx", [
    { edit: 1, where: "Costs", before: "1200", after: "1350" },
    { edit: 2, where: "Rooms", after: "Hall\nBath" },
    { edit: 3, where: "Plan", before: `${long}May ${long}`, after: `${long}June ${long}` },
  ]);
  const [uri, ...rest] = text.split("\n");
  expect(uri).toBe("resource://notes/a.docx");
  expect(rest.slice(0, 8)).toEqual([
    "",
    "Costs",
    "- 1200",
    "+ 1350",
    "",
    "Rooms",
    "+ Hall",
    "+ Bath",
  ]);
  expect(text).toMatch(/\n- .*word May word.*\n\+ .*word June word/);
  expect(text.length).toBeLessThan(1500);
});

test("more changes than a person reads are cut, and it says how many", () => {
  const places = Array.from({ length: 100 }, (_, i) => ({
    edit: i + 1,
    where: `Part ${i}`,
    after: `line ${i}\n`.repeat(100),
  }));
  const text = changeLines("resource://notes/a.docx", places);
  expect(text.length).toBeLessThan(40_000);
  expect(text).toMatch(/… not all is shown: \d+ of 100 changes are cut$/);
});
