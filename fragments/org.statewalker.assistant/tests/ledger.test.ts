// What is kept of an outside service's answer: what it holds, as people know it, and no address that
// is not of the web.

import { expect, test } from "vitest";
import { itemsOf } from "../src/ledger.js";

test("the issues of a list, whatever holds it, by number and title, with their pages", () => {
  const issues = [
    { number: 12, title: "The cart", html_url: "https://git.example/12", body: "private words" },
    { number: 15, title: "Prices", url: "javascript:alert(1)" },
    { state: "no title" },
  ];
  const items = [
    { title: "#12 The cart", link: "https://git.example/12" },
    { title: "#15 Prices" },
  ];
  expect(itemsOf(JSON.stringify(issues))).toEqual(items);
  expect(itemsOf(JSON.stringify({ total: 2, items: issues }))).toEqual(items);
  expect(itemsOf(JSON.stringify(issues[0]))).toEqual([items[0]]);
  expect(itemsOf(JSON.stringify({ key: "SHOP-1", summary: "Prices" }))).toEqual([
    { title: "SHOP-1 Prices" },
  ]);
});

test("none of a text, or of data without titles; long ones are cut", () => {
  for (const text of ["2 issues", "", "null", "7", "[]", '{"a":{"b":1}}', "[[1]]"])
    expect(itemsOf(text), text).toEqual([]);
  const many = Array.from({ length: 80 }, () => ({ name: "x".repeat(500) }));
  const items = itemsOf(JSON.stringify(many));
  expect(items).toHaveLength(50);
  expect(items[0]?.title).toHaveLength(201);
});
