// Rows into a workbook the grid opens.

import { strFromU8, unzipSync } from "fflate";
import { expect, test } from "vitest";
import { workbookOf } from "../client/csv.js";

test("a workbook keeps every value as its text", () => {
  const row = ["007", "", "<b>&\u0001"];
  const book = workbookOf([row, Array.from({ length: 28 }, (_, i) => `${i}`)]) as Uint8Array;
  const sheet = strFromU8(unzipSync(book)["xl/worksheets/sheet1.xml"] as Uint8Array);
  expect(sheet).toContain('<c r="A1" t="inlineStr"><is><t xml:space="preserve">007</t></is></c>');
  expect(sheet).toContain(">&lt;b&gt;&amp;</t>");
  expect(sheet).not.toContain('r="B1"');
  expect(sheet).toContain('<c r="AB2"');
});

test("more than a sheet, or the browser, holds: no workbook", () => {
  // 7 million cells: 460 million characters of XML
  const row = Array.from({ length: 20 }, () => "123");
  expect(workbookOf(Array.from({ length: 350_000 }, () => row))).toBeUndefined();
  expect(workbookOf([Array.from({ length: 16_385 }, () => "x")])).toBeUndefined();
});
