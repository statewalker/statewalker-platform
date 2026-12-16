// The JavaScript fragment's syntax work (statewalker-root#705), on its own: what the type stripper
// and the minifier print for code the resource-views test does not show. The rule: valid
// JavaScript, or an error naming what is not supported; never wrong JavaScript.

import { describe, expect, test } from "vitest";
import { minify, parse, stripTypes } from "../fragments/org.statewalker.javascript/syntax.ts";

const strip = (ts: string) => stripTypes(ts, parse(ts));
const min = (ts: string) => minify(ts, parse(ts));
/** Throws a SyntaxError when `js` is not valid JavaScript (a module body). */
const valid = (js: string) => new Function(js.replace(/^\s*(import|export)\b.*$/gm, ""));

describe("minify", () => {
  test("a statement ending at a newline without a semicolon keeps its line", () => {
    const out = min("let x = 1\nlet y = x\n(function(){})\n");
    expect(out).toBe("let x=1\nlet y=x\n(function(){})");
    expect(() => valid(out)).not.toThrow();
  });

  test("a template literal is kept whole, its interpolations too", () => {
    expect(min("const s = `a ${n} b`;\n")).toBe("const s=`a ${n} b`;");
  });
});

describe("stripTypes", () => {
  test("optional parameters and properties, definite properties", () => {
    const out = strip(
      "function f(a?: number) { return a; }\nclass C { x?: string; y!: number; }\n",
    );
    expect(out).toBe("function f(a) { return a; }\nclass C { x; y; }\n");
    expect(() => valid(out)).not.toThrow();
  });

  test("type-only import and export specifiers go; a mixed import keeps its values", () => {
    expect(
      strip("import { type X, Y } from './y';\nexport type { X } from './x';\nexport { Y };\n"),
    ).toBe("import { Y } from './y';\nexport { Y };\n");
  });

  test("code the parser does not understand is refused, not printed", () => {
    expect(() => strip("class C { m?(): void {} }\n")).toThrow(/syntax error/);
  });
});
