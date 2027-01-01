// What a page tells of a chosen element, bounded, and how a React element knows its place
// (statewalker/statewalker-root#1238). The choosing itself needs a browser: tests/browser.test.ts.

import { expect, test } from "vitest";
import { elementTold, MOST, withDrawn } from "../client/choose.js";

test("what a page tells of an element is taken in part: short texts, whole places, nothing else", () => {
  expect(elementTold(undefined)).toBeUndefined();
  expect(elementTold({ tag: "b><script" })).toBeUndefined();
  const told = elementTold({
    tag: "button",
    name: "x".repeat(5000),
    html: 7,
    path: "#a",
    more: "no",
    places: [
      { file: "src/app.tsx", line: 4, column: 9 },
      { file: "", line: 1 },
      { file: "src/b.tsx", line: "4" },
      null,
      { file: "past the most" },
    ],
  });
  expect(told).toEqual({
    tag: "button",
    name: "x".repeat(MOST.name),
    html: "",
    path: "#a",
    places: [{ file: "src/app.tsx", line: 4 }, { file: "src/b.tsx" }],
  });
});

test("a module built for development tells where each React element is written; no line moves", () => {
  const code = [
    'const _jsxFileName = "src/app.tsx";import {jsxDEV as _jsxDEV, Fragment as _F} from "https://cdn/react/jsx-dev-runtime"; import { useState } from "https://cdn/react";',
    "export const App = () => _jsxDEV(_F, {}, void 0, false, {fileName: _jsxFileName, lineNumber: 2}, this);",
  ].join("\n");
  const made = withDrawn(code);
  expect(made.split("\n")).toHaveLength(2);
  expect(made.split("\n")[1]).toBe(code.split("\n")[1]);
  expect(made).toContain(
    'import {jsxDEV as __own0__jsxDEV, Fragment as _F} from "https://cdn/react/jsx-dev-runtime"'.replace(
      "{jsx",
      "{ jsx",
    ),
  );
  expect(made).toContain('import { useState } from "https://cdn/react";');
  // what it makes runs, and is what React made
  const told: unknown[] = [];
  const run = new Function(
    "__own0__jsxDEV",
    `${/function _jsxDEV.*?return e\}/.exec(made)?.[0]}; return _jsxDEV("b", {a: 1}, "k", false, {fileName: "f", lineNumber: 3})`,
  );
  Object.assign(globalThis, { __statewalkerDrawn: (...all: unknown[]) => told.push(all) });
  const element = run((tag: string, props: object, key: string) => ({ tag, props, key }));
  expect(element).toEqual({ tag: "b", props: { a: 1 }, key: "k" });
  expect(told).toEqual([[element, { fileName: "f", lineNumber: 3 }]]);
  // the built one is left alone
  for (const other of ['import {jsx as _jsx} from "react/jsx-runtime";', "const jsxDEV = 1;"])
    expect(withDrawn(other)).toBe(other);
});
