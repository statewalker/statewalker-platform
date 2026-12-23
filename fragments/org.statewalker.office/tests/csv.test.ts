// CSV text into rows, and rows into a workbook the grid opens.

import { strFromU8, unzipSync } from "fflate";
import { expect, test } from "vitest";
import { decodeText, parseCsv, workbookOf } from "../client/csv.js";

test("quoted fields, doubled quotes, line breaks in quotes, empty fields", () => {
  expect(parseCsv('a,"b, ""c""\nd",e\r\n1,,3\n')).toEqual([
    ["a", 'b, "c"\nd', "e"],
    ["1", "", "3"],
  ]);
  expect(parseCsv("a,b,")).toEqual([["a", "b", ""]]);
  expect(parseCsv("a\n\nb")).toEqual([["a"], [""], ["b"]]);
  expect(parseCsv("")).toEqual([]);
  // a quote never closed takes the rest
  expect(parseCsv('a,"b\nc')).toEqual([["a", "b\nc"]]);
});

test("the separator is the one the first line uses, outside quotes", () => {
  expect(parseCsv('"a,b,c";d\n1;2')).toEqual([
    ["a,b,c", "d"],
    ["1", "2"],
  ]);
  expect(parseCsv("a\tb\n1\t2,5")[1]).toEqual(["1", "2,5"]);
  // decimal commas, on a first line with no header
  expect(parseCsv("1,5;2,5;3,5\r\n4,0;5,25;6,1")).toEqual([
    ["1,5", "2,5", "3,5"],
    ["4,0", "5,25", "6,1"],
  ]);
  expect(parseCsv("12;1,5;2,5")).toEqual([["12", "1,5", "2,5"]]);
  expect(parseCsv("Smith; John,42")).toEqual([["Smith; John", "42"]]);
});

test("UTF-8 and UTF-16 with their marks, plain UTF-8, and Excel's Windows-1252", () => {
  expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0x61]))).toBe("a");
  expect(decodeText(new Uint8Array([0xff, 0xfe, 0x61, 0]))).toBe("a");
  expect(decodeText(new TextEncoder().encode("Zoë"))).toBe("Zoë");
  expect(decodeText(new Uint8Array([0x5a, 0x6f, 0xeb]))).toBe("Zoë");
});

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
