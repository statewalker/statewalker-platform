// @vitest-environment jsdom
// Where bookmarks and links lead (client/targets.ts), and a thumbnail's size: a PDF is written by
// anyone, so what it asks for is kept within bounds.

import {
  PdfActionType,
  type PdfBookmarkObject,
  type PdfDocumentObject,
  type PdfLinkTarget,
  PdfZoomMode,
} from "@embedpdf/models";
import { expect, test } from "vitest";
import { bookmarkAt, flatBookmarks, targetAddress, targetPlace } from "../client/targets.js";
import { thumbnailSize } from "../client/thumbnail.js";

const page = { size: { width: 600, height: 800 }, rotation: 0 };
const pdf = { pageCount: 2, pages: [page, page] } as unknown as PdfDocumentObject;
const uri = (address: string): PdfLinkTarget => ({
  type: "action",
  action: { type: PdfActionType.URI, uri: address },
});
const place = (pageIndex: number, y?: number) =>
  ({
    type: "destination",
    destination: {
      pageIndex,
      zoom:
        y === undefined
          ? { mode: PdfZoomMode.FitPage }
          : { mode: PdfZoomMode.XYZ, params: { x: 0, y, zoom: 0 } },
      view: [],
    },
  }) as PdfLinkTarget;

test("only web and mail addresses are followed", () => {
  expect(targetAddress(uri("https://example.org/a"))).toBe("https://example.org/a");
  expect(targetAddress(uri("mailto:a@example.org"))).toBe("mailto:a@example.org");
  for (const address of ["javascript:alert(1)", " JavaScript:alert(1)", "data:text/html,x"])
    expect(targetAddress(uri(address))).toBeUndefined();
  for (const address of ["file:///etc/passwd", "../a.pdf", ""])
    expect(targetAddress(uri(address))).toBeUndefined();
});

test("a place is a page of the document, and how far down it", () => {
  expect(targetPlace(place(1, 700), pdf)).toEqual({ page: 2, y: 100 });
  expect(targetPlace(place(0), pdf)).toEqual({ page: 1, y: 0 });
  expect(targetPlace(place(0, 1e9), pdf)).toEqual({ page: 1, y: 0 });
  expect(targetPlace(place(7, 10), pdf)).toBeUndefined();
  expect(targetPlace(uri("https://example.org"), pdf)).toBeUndefined();
});

test("bookmarks are listed in reading order, however deep, up to a limit", () => {
  const marks: PdfBookmarkObject[] = [
    { title: "One", target: place(0), children: [{ title: "One.1", target: place(1) }] },
    { title: " " },
    { title: "Two" },
  ];
  expect(flatBookmarks(marks, pdf)).toEqual([
    { level: 1, label: "One", place: { page: 1, y: 0 } },
    { level: 2, label: "One.1", place: { page: 2, y: 0 } },
    { level: 1, label: "Two", place: undefined },
  ]);
  let deep: PdfBookmarkObject = { title: "end" };
  for (let i = 0; i < 50_000; i++) deep = { title: "x", children: [deep] };
  expect(flatBookmarks([deep], pdf, 100)).toHaveLength(100);
});

test("the bookmark read is the last one before what is at the top", () => {
  const marks = [
    { level: 1, label: "One", place: { page: 1, y: 100 } },
    { level: 1, label: "Nowhere", place: undefined },
    { level: 1, label: "Three", place: { page: 3, y: 0 } },
    { level: 1, label: "Two", place: { page: 2, y: 400 } },
  ];
  const at = (page: number, y: number) => marks[bookmarkAt(marks, { page, y })]?.label;
  expect([at(1, 0), at(1, 90), at(2, 0), at(2, 500), at(9, 0)]).toEqual([
    undefined,
    "One",
    "One",
    "Two",
    "Three",
  ]);
});

test("a thumbnail keeps the page's shape, turned with it, and is never empty", () => {
  const upright = thumbnailSize({ size: page.size, rotation: 0 }, 0);
  const turned = thumbnailSize({ size: page.size, rotation: 1 }, 0);
  expect(upright.width / upright.height).toBeCloseTo(600 / 800, 1);
  expect(turned.width / turned.height).toBeCloseTo(800 / 600, 1);
  expect(thumbnailSize({ size: page.size, rotation: 1 }, 1)).toEqual(upright);
  const line = thumbnailSize({ size: { width: 1, height: 1e7 }, rotation: 0 }, 0);
  expect(line.width).toBe(1);
  expect(line.height).toBeLessThan(1000);
});
