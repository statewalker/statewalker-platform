// An SVG file as its own text: what a change leaves as it was.

import { expect, test } from "vitest";
import {
  attribute,
  doubled,
  type Part,
  readParts,
  swapped,
  withAttributes,
  withChild,
  without,
  withWords,
} from "../client/source.js";

const FILE = `<?xml version="1.0"?>
<!DOCTYPE svg [ <!ENTITY ns "http://www.w3.org/2000/svg"> ]>
<!-- made by <hand> -->
<svg xmlns="&ns;" viewBox='0 0 10 10'>
  <metadata><x:y a="1>0"/></metadata>
  <g id="a"   fill = 'red'>
    <rect x="1" y="2" width="3" height="4"/>
    <text>a &lt; b</text>
  </g>
  <style><![CDATA[ g > rect { stroke: blue } </g> ]]></style>
  <g/>
</svg>
`;
const parts = (text = FILE) => readParts(text) as Part[];
const named = (name: string, text = FILE, n = 0) =>
  parts(text).filter((p) => p.name === name)[n] as Part;

test("the elements of a file, and where each is", () => {
  expect(parts().map((p) => p.name)).toEqual([
    "svg",
    "metadata",
    "y",
    "g",
    "rect",
    "text",
    "style",
    "g",
  ]);
  expect(FILE.slice(...named("rect").at)).toBe('<rect x="1" y="2" width="3" height="4"/>');
  expect(FILE.slice(...(named("text").inside ?? [0, 0]))).toBe("a &lt; b");
  expect(FILE.slice(...named("g").at)).toMatch(/^<g id="a"[\s\S]*<\/g>$/);
  const rect = named("rect");
  expect(rect.parent?.children[0]).toBe(rect);
  expect(attribute(named("y"), "a")).toBe("1>0");
});

test.each([
  ["nothing", ""],
  ["an end that is missing", "<svg><g></svg>"],
  ["a second root", "<svg/><svg/>"],
  ["an attribute without quotes", "<svg a=1/>"],
  ["a comment without an end", "<svg><!-- </svg>"],
])("no document: %s", (_, text) => expect(readParts(text)).toBeUndefined());

test("attributes are changed, added and taken away in their place", () => {
  const g = named("g");
  const text = withAttributes(FILE, g, { fill: `"it's"`, id: undefined, opacity: "0.5" });
  expect(text).toBe(
    FILE.replace(` id="a"   fill = 'red'`, `   fill = '&quot;it&apos;s&quot;' opacity="0.5"`),
  );
  expect(attribute(named("g", text), "fill")).toBe(`"it's"`);
  expect(withAttributes(FILE, g, { fill: "red", none: undefined })).toBe(FILE);
});

test("a child goes on a line of its own, over the others", () => {
  const into = withChild(FILE, named("g"), "<line/>");
  expect(into.text).toBe(FILE.replace("</text>\n", "</text>\n    <line/>\n"));
  expect(into.text.slice(into.at)).toMatch(/^<line\/>/);
  const empty = withChild(FILE, named("g", FILE, 1), "<line/>");
  expect(empty.text).toBe(FILE.replace("  <g/>", "  <g>\n    <line/>\n  </g>"));
  expect(empty.text.slice(empty.at)).toMatch(/^<line\/>/);
  const page = '<svg xmlns="http://www.w3.org/2000/svg">\n</svg>\n';
  const first = withChild(page, named("svg", page), "<line/>");
  expect(first.text).toBe('<svg xmlns="http://www.w3.org/2000/svg">\n  <line/>\n</svg>\n');
  expect(withChild("<svg><g></g></svg>", named("g", "<svg><g></g></svg>"), "<line/>").text).toBe(
    "<svg><g>\n  <line/>\n</g></svg>".replace(/\n {0,2}/g, ""),
  );
});

test("a part is taken away with its line, doubled without its name, and moved over the next", () => {
  expect(without(FILE, named("rect"))).toBe(
    FILE.replace('\n    <rect x="1" y="2" width="3" height="4"/>', ""),
  );
  const copy = doubled(FILE, named("g"));
  expect(readParts(copy.text)?.filter((p) => p.name === "g")).toHaveLength(3);
  expect(copy.text.slice(copy.at)).toMatch(/^<g {3}fill = 'red'>\n {4}<rect/);
  const over = swapped(FILE, named("rect"), named("text"));
  expect(over.text).toContain(
    '    <text>a &lt; b</text>\n    <rect x="1" y="2" width="3" height="4"/>\n',
  );
  expect(over.text.slice(over.at)).toMatch(/^<rect/);
  const under = swapped(FILE, named("text"), named("rect"));
  expect(under.text).toBe(over.text);
  expect(under.text.slice(under.at)).toMatch(/^<text/);
});

test("the words of a text are typed anew", () => {
  const text = withWords(FILE, named("text"), "1 < 2 & 3");
  expect(text).toBe(FILE.replace("a &lt; b", "1 &lt; 2 &amp; 3"));
});
