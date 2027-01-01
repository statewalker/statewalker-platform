// How the shapes of an SVG file are moved, sized, painted, hidden and locked: as changes of their
// attributes.

import { expect, test } from "vitest";
import { readTransform, times, writeTransform } from "../client/matrix.js";
import {
  drawnIn,
  EMPTY,
  fitted,
  hide,
  isHidden,
  isLayer,
  isLocked,
  keyOf,
  lock,
  moved,
  nameOf,
  pageOf,
  painted,
  paintOf,
  plainWords,
  seenPaint,
  shapeBetween,
  sized,
} from "../client/shapes.js";
import { type Part, readParts, withAttributes } from "../client/source.js";

const part = (markup: string, n = 1) => (readParts(`<svg>${markup}</svg>`) as Part[])[n] as Part;
const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

test("transforms are read, put together and written", () => {
  const near = (text: string) => readTransform(text)?.map((n) => Number(n.toFixed(3)));
  expect(near("translate(10, 20) scale(2)")).toEqual([2, 0, 0, 2, 10, 20]);
  expect(near("rotate(90 10 10)")).toEqual([0, 1, -1, 0, 20, 0]);
  expect(near("skewX(45)")).toEqual([1, 0, 1, 1, 0, 0]);
  expect(readTransform("rotate(1deg)")).toBeUndefined();
  expect(readTransform(undefined)).toEqual([1, 0, 0, 1, 0, 0]);
  expect(writeTransform([1, 0, 0, 1, 1.23456, 0])).toBe("translate(1.235 0)");
  expect(writeTransform([1, 0, 0, 1, 0, 0])).toBeUndefined();
  expect(writeTransform(times([2, 0, 0, 2, 0, 0], [1, 0, 0, 1, 3, 4]))).toBe("matrix(2 0 0 2 6 8)");
});

test.each([
  ['<rect x="1" y="2" width="3" height="4"/>', { x: "11", y: "1.5" }],
  ["<rect width='3' height='4'/>", { x: "10", y: "-0.5" }],
  ['<circle cx="1" cy="2px" r="3"/>', { cx: "11", cy: "1.5" }],
  ['<line x1="0" y1="0" x2="5" y2="5"/>', { x1: "10", y1: "-0.5", x2: "15", y2: "4.5" }],
  ['<path d="M0 0h1"/>', { transform: "translate(10 -0.5)" }],
  ['<path d="M0 0h1" transform="translate(1,1)"/>', { transform: "translate(11 0.5)" }],
  ['<rect x="1" transform="scale(2)"/>', { transform: "matrix(2 0 0 2 10 -0.5)" }],
  ['<rect x="50%" y="1"/>', { transform: "translate(10 -0.5)" }],
  ['<text x="1" y="1"><tspan x="1">a</tspan></text>', { transform: "translate(10 -0.5)" }],
])("moved: %s", (markup, changes) => {
  expect(moved(part(markup), 10, -0.5)).toEqual(changes);
});

test("what can't be read is not moved", () => {
  expect(moved(part('<path transform="turn(1)"/>'), 1, 1)).toBeUndefined();
});

test.each([
  [
    '<rect x="0" y="0" width="10" height="10" rx="2"/>',
    { x: "5", y: "5", width: "20", height: "5" },
  ],
  ['<ellipse cx="5" cy="5" rx="5" ry="5"/>', { cx: "15", cy: "7.5", rx: "10", ry: "2.5" }],
  ['<line x1="10" y1="0" x2="0" y2="10"/>', { x1: "25", y1: "5", x2: "5", y2: "10" }],
  ['<path d="M0 0h10v10z"/>', { transform: "matrix(2 0 0 0.5 5 5)" }],
])("sized: %s", (markup, changes) => {
  expect(sized(part(markup), box(0, 0, 10, 10), box(5, 5, 20, 5))).toEqual(changes);
});

test("a flat box keeps its height", () => {
  expect(fitted(box(0, 5, 10, 0), box(0, 5, 20, 0))).toEqual([2, 0, 0, 1, 0, 0]);
});

test("paint is said where it is said already", () => {
  const styled = part('<rect fill="red" style="fill:url(data:a;b); stroke : blue"/>');
  expect(paintOf(styled, "fill")).toBe("url(data:a;b)");
  expect(painted(styled, "fill", "green")).toEqual({ style: "fill:green;stroke:blue" });
  expect(painted(styled, "opacity", "0.5")).toEqual({ opacity: "0.5" });
  // where a rule of the file's own sheet would win over an attribute
  expect(painted(styled, "opacity", "0.5", true)).toEqual({
    style: "fill:url(data:a;b);stroke:blue;opacity:0.5",
  });
  expect(painted(part("<text/>"), "font-size", "12", true)).toEqual({ style: "font-size:12px" });
  expect(painted(part('<rect style="fill:red"/>'), "fill", undefined)).toEqual({
    style: undefined,
  });
  const inner = part('<g fill="red"><rect/><path fill="inherit"/></g>', 3);
  expect(seenPaint(inner, "fill")).toBe("red");
  expect(seenPaint(inner, "stroke")).toBeUndefined();
});

test("parts are hidden and locked, as Inkscape does in its own files", () => {
  const rect = part('<rect style="display:inline"/>');
  const text = withAttributes('<svg><rect style="display:inline"/></svg>', rect, hide(rect, true));
  expect(text).toBe('<svg><rect style="display:none"/></svg>');
  expect(isHidden(readParts(text)?.[1] as Part)).toBe(true);
  expect(lock(part("<g/>"), true)).toEqual({ "data-locked": "true" });
  const own = readParts('<svg xmlns:sodipodi="s"><g sodipodi:insensitive="true"><path/></g></svg>');
  expect(lock(own?.[1] as Part, true)).toEqual({ "sodipodi:insensitive": "true" });
  expect(isLocked(own?.[2] as Part)).toBe(true);
  expect(isLocked(part("<g/>"))).toBe(false);
});

test("names, keys and what is drawn", () => {
  const text = `<svg><defs><path/></defs><g inkscape:groupmode="layer" inkscape:label="Roof"><path id="p"/><text> Lay <tspan>it</tspan> </text><rect><title>Door</title></rect><metadata/></g></svg>`;
  const [root, , , layer, path, words, , rect] = readParts(text) as Part[];
  expect(drawnIn(root as Part)).toEqual([layer]);
  expect(drawnIn(layer as Part)).toEqual([path, words, rect]);
  expect([layer, path, words, rect].map((p) => nameOf(text, p as Part))).toEqual([
    "Roof",
    "p",
    "Lay it",
    "Door",
  ]);
  expect([layer, path, words].map((p) => keyOf(p as Part))).toEqual(["//1", "#p", "//1/1"]);
  expect(isLayer(layer as Part)).toBe(true);
  expect(plainWords(text, words as Part)).toBeUndefined();
});

test("the page: its own coordinates and its size on the screen", () => {
  const page = (markup: string) => pageOf((readParts(markup) as Part[])[0] as Part);
  expect(page(EMPTY)).toEqual({ ...box(0, 0, 800, 600), shownWidth: 800, shownHeight: 600 });
  expect(page('<svg viewBox="-5 0 10 20" width="1in"/>')).toEqual({
    ...box(-5, 0, 10, 20),
    shownWidth: 96,
    shownHeight: 192,
  });
  expect(page("<svg/>")).toEqual({ ...box(0, 0, 300, 150), shownWidth: 300, shownHeight: 150 });
  expect(page('<svg width="100%" height="50"/>').shownHeight).toBe(50);
});

test("a new shape, from one corner to another", () => {
  const paint = { fill: "#abc", stroke: "none", width: "2" };
  expect(shapeBetween("rectangle", { x: 5, y: 5 }, { x: 1, y: 1 }, paint)).toBe(
    '<rect x="1" y="1" width="4" height="4" fill="#abc"/>',
  );
  expect(
    shapeBetween("ellipse", { x: 0, y: 0 }, { x: 4, y: 2 }, { ...paint, stroke: "#000" }, "svg:"),
  ).toBe('<svg:ellipse cx="2" cy="1" rx="2" ry="1" fill="#abc" stroke="#000" stroke-width="2"/>');
  expect(shapeBetween("line", { x: 5, y: 5 }, { x: 1, y: 1 }, paint)).toBe(
    '<line x1="5" y1="5" x2="1" y2="1" stroke="#333333" stroke-width="2"/>',
  );
});
