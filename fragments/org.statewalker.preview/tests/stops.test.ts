// Places of the previewed page and of the sources, both ways: through a module's source map, or
// the file copied as it is; a breakpoint goes before a statement, never into one.

import { expect, test } from "vitest";
import { mapOf, sourceOf } from "../client/places.js";
import { withBreakpoints } from "../client/stops.js";

const project = "resource://w/web";
const output = `${project}/build`;
const at = (path: string) => ({ project, output, path });

/** Reads the files given by their path in the output. */
const reads = (files: Record<string, unknown>) => async (uri: string) => {
  const file = files[uri.slice(output.length + 1)];
  return file === undefined ? undefined : typeof file === "string" ? file : JSON.stringify(file);
};
/** The code with a mark in place of each stop. */
const marked = (code: string) =>
  code.replace(
    /globalThis\.dispatchEvent\?\.\(new CustomEvent\("statewalker-reached",\{detail:"([^"]+)"\}\)\);debugger;/g,
    (_, name: string) => `<${name.slice(project.length + 1)}>`,
  );

test("a place of a module is found in its source, a copied file's is its own", async () => {
  const read = reads({
    "src/main.js.map": { sources: ["main.ts"], mappings: "AAAA;AACA;AACA" },
    // a bundler's: a file outside the output, several segments in a line
    "app.js.map": { sources: ["../src/a.ts", "../src/b.ts"], mappings: "AAAA,ICEE" },
  });
  const from = (path: string) => sourceOf(read, project, output, `http://ps-x.localhost/${path}`);
  expect(await from("src/main.js?v=1:2:5")).toEqual({
    uri: `${project}/src/main.ts`,
    line: 2,
    column: 1,
  });
  expect(await from("app.js:1:2")).toEqual({ uri: `${project}/src/a.ts`, line: 1, column: 1 });
  expect(await from("app.js:1:9")).toEqual({ uri: `${project}/src/b.ts`, line: 3, column: 3 });
  expect(await from(":3:1")).toEqual({ uri: `${project}/index.html`, line: 3, column: 1 });
  expect(await from("plain.js:4:2")).toEqual({ uri: `${project}/plain.js`, line: 4, column: 2 });
});

test("a map that leaves the project, or does not hold, names nothing", async () => {
  const read = reads({
    "a.js.map": { sources: ["../../other/a.ts", "https://x/a.ts"], mappings: "AAAA" },
    "b.js.map": "{",
  });
  expect((await mapOf(read, project, output, "a.js"))?.sources).toEqual([undefined, undefined]);
  expect(await mapOf(read, project, output, "b.js")).toBeUndefined();
});

test("a breakpoint stops at the first statement of its line, or after it", async () => {
  const code = [
    'import { x } from "./x.js";',
    "function run(a) {",
    "  if (a) go(a);",
    "",
    "  return {",
    "    a,",
    "  };",
    "}",
    "run(1); run(2);",
    "",
  ].join("\n");
  const stopped = async (...lines: number[]) =>
    marked(await withBreakpoints(code, reads({}), at("m.js"), { [`${project}/m.js`]: lines }))
      .split("\n")
      .flatMap((line, i) => (line.includes("<") ? [`${i + 1}: ${line.trim()}`] : []));
  expect(await stopped(3)).toEqual(["3: <m.js:3>if (a) go(a);"]);
  // a function's first line is for what is in it, an empty line for the next statement
  expect(await stopped(2)).toEqual(["3: <m.js:2>if (a) go(a);"]);
  expect(await stopped(4)).toEqual(["5: <m.js:4>return {"]);
  // inside a statement: that statement
  expect(await stopped(6)).toEqual(["5: <m.js:6>return {"]);
  expect(await stopped(9, 3)).toEqual(["3: <m.js:3>if (a) go(a);", "9: <m.js:9>run(1); run(2);"]);
  // after the last statement there is nowhere to stop; other files' do not count
  expect(await stopped(40)).toEqual([]);
  expect(
    await withBreakpoints(code, reads({}), at("m.js"), { "resource://w/web2/m.js": [3] }),
  ).toBe(code);
});

test("a breakpoint of a source stops in the module built from it", async () => {
  const read = reads({ "src/main.js.map": { sources: ["main.ts"], mappings: "AAAA;AACA;AACA" } });
  const breakpoints = { [`${project}/src/main.ts`]: [2] };
  expect(
    marked(await withBreakpoints("a();\nb();\nc();\n", read, at("src/main.js"), breakpoints)),
  ).toBe("a();\n<src/main.ts:2>b();\nc();\n");
});
