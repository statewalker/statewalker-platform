// The texts of a search's results cut to a size (src/passages.ts): around what was found, whole lines,
// a table's rows under its header; the short ones whole, the long ones all as long.

import { expect, test } from "vitest";
import { passage, shares } from "../src/passages.js";

const lines = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, i) => `Line ${from + i} says nothing of it.`).join("\n");

test("a text that fits stays as it is", () => {
  expect(passage("A short one.", 500, "short")).toBe("A short one.");
});

test("a long one is cut around the words looked for, at the ends of lines", () => {
  const text = `${lines(0, 100)}\nThe wages are paid on Friday.\n${lines(100, 200)}`;
  const cut = passage(text, 300, "When are wages paid?");
  expect(cut).toContain("The wages are paid on Friday.");
  expect(cut.length).toBeLessThanOrEqual(302);
  expect(cut).toMatch(/^…Line \d+ says/);
  expect(cut).toMatch(/of it\.…$/);
});

test("where the words stand closest together, whatever their accents and endings", () => {
  const text = `Le résumé.\n${lines(0, 40)}\nLes réunions du comité.\n${lines(40, 80)}\nUne réunion.`;
  expect(passage(text, 200, "reunion comite")).toContain("Les réunions du comité.");
  const rows = Array.from(
    { length: 60 },
    (_, i) => `| R${i} | ${i === 41 ? "door" : "wall"}, fire-rated |`,
  );
  const table = `| Number | What |\n| --- | --- |\n${rows.join("\n")}`;
  const cut = passage(table, 300, "the fire-rated door");
  expect(cut).toContain("| R41 | door, fire-rated |");
  // the rows left say what their cells are
  expect(cut.startsWith("| Number | What |\n| --- | --- |\n…\n| R")).toBe(true);
});

test("found by its meaning only: from the part that was found", () => {
  const part = lines(100, 110);
  const cut = passage(`${lines(0, 100)}\n${part}\n${lines(110, 200)}`, 200, "holidays", part);
  expect(cut.startsWith("…Line 100 ")).toBe(true);
});

test("the short texts are whole, and what they leave goes to the long ones", () => {
  expect(shares([100, 5000, 300, 9000], 4400)).toBe(2000);
  expect(shares([100, 200], 500)).toBe(Number.POSITIVE_INFINITY);
  expect(shares([], 500)).toBe(Number.POSITIVE_INFINITY);
});

test("a text made to be slow is cut at once", () => {
  const text = "ab ".repeat(100_000);
  const at = Date.now();
  expect(passage(text, 1000, `ab ${"ab".repeat(400)} b a`).length).toBeLessThanOrEqual(1002);
  expect(Date.now() - at).toBeLessThan(1000);
});
