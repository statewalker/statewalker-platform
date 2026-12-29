// The language service on its own (src/service.ts), host-free: a project's files in, symbols,
// diagnostics, completions, quick info and definitions out, at offsets and 1-based lines and
// columns. TypeScript's libraries come from the loader the host gives (here Node's, ./node).

import { expect, test } from "vitest";
import { loadLibs } from "../src/libs.js";
import { nodeLibs } from "../src/node.js";
import { createTypeScriptProject } from "../src/service.js";

const MAIN = `import { greet, type Person } from "./greet";

const alice: Person = { name: "Alice" };
document.title = greet(alice);
`;
const GREET = `/** Someone to greet. */
export interface Person {
  name: string;
}

/** A greeting for a person. */
export function greet(person: Person): string {
  return \`Hello, \${person.name}\`;
}

export class Greeter {
  count = 0;
  hello(person: Person) {
    this.count++;
    return greet(person);
  }
}
`;

async function project(
  files: Record<string, string> = { "src/main.ts": MAIN, "src/greet.ts": GREET },
) {
  const p = createTypeScriptProject(await loadLibs(nodeLibs));
  p.setFiles(new Map(Object.entries(files)));
  return p;
}

const at = (text: string, needle: string, delta = 0) => text.indexOf(needle) + delta;

test("a file's symbols: its declarations, nested, at their lines", async () => {
  const p = await project();
  const symbols = p.symbols("src/greet.ts");
  expect(symbols.map((s) => [s.name, s.kind, s.line])).toEqual([
    ["Person", "interface", 2],
    ["greet", "function", 7],
    ["Greeter", "class", 11],
  ]);
  const greeter = symbols.find((s) => s.name === "Greeter");
  expect(greeter?.children?.map((c) => [c.name, c.kind])).toEqual([
    ["count", "property"],
    ["hello", "method"],
  ]);
});

test("no diagnostics for a correct project, with the DOM's types; a type error at its place", async () => {
  const p = await project();
  expect(p.diagnostics("src/main.ts")).toEqual([]);
  p.setFile("src/main.ts", MAIN.replace('name: "Alice"', "name: 42"));
  const [d, ...rest] = p.diagnostics("src/main.ts");
  expect(rest).toEqual([]);
  expect(d).toMatchObject({ severity: "error", code: 2322, line: 3, column: 25 });
  expect(d?.message).toMatch(/number.*string/);
});

test("a syntax error is a diagnostic too", async () => {
  const p = await project({ "a.ts": "const x = ;\n" });
  const [d] = p.diagnostics("a.ts");
  expect(d).toMatchObject({ severity: "error", line: 1 });
});

test("a package's module it cannot see is not an error; a missing file of the project is", async () => {
  const p = await project({
    "a.ts": 'import { h } from "preact";\nimport { x } from "./nothing";\n',
  });
  const codes = p.diagnostics("a.ts").map((d) => [d.code, d.line]);
  expect(codes).toEqual([[2307, 2]]);
});

test("completions after a dot: the members of the type, where the word starts", async () => {
  const text = `${MAIN}const g = new Greeter();\ng.he`;
  const p = await project({
    "src/main.ts": text.replace("greet, type", "greet, Greeter, type"),
    "src/greet.ts": GREET,
  });
  const source = p.file("src/main.ts") ?? "";
  const { from, entries } = p.completions("src/main.ts", source.length);
  expect(from).toBe(source.length - 2);
  expect(entries.map((e) => e.name)).toContain("hello");
  expect(entries.find((e) => e.name === "hello")?.kind).toBe("method");
});

test("quick info: a symbol's type and its documentation", async () => {
  const p = await project();
  const info = p.quickInfo("src/main.ts", at(MAIN, "greet(alice)", 1));
  expect(info?.text).toBe("(alias) greet(person: Person): string\nimport greet");
  expect(info?.documentation).toBe("A greeting for a person.");
  expect(p.quickInfo("src/main.ts", MAIN.indexOf("\n\n"))).toBeUndefined();
});

test("go to definition: the file, line and column of the declaration", async () => {
  const p = await project();
  const [d] = p.definition("src/main.ts", at(MAIN, "greet(alice)", 1));
  expect(d).toMatchObject({ path: "src/greet.ts", line: 7, column: 17, name: "greet" });
  // a library's declaration: named by the library, not a project file
  const [lib] = p.definition("src/main.ts", at(MAIN, "document", 1));
  expect(lib?.path).toBeUndefined();
  expect(lib?.lib).toBe("lib.dom.d.ts");
});

test("a file's text changes: the service follows it", async () => {
  const p = await project();
  p.setFile("src/greet.ts", `${GREET}export const extra = 1;\n`);
  expect(p.symbols("src/greet.ts").map((s) => s.name)).toContain("extra");
  p.setFiles(new Map([["src/other.ts", "export const y = 2;\n"]]));
  expect(p.file("src/greet.ts")).toBeUndefined();
  expect(p.symbols("src/other.ts").map((s) => s.name)).toEqual(["y"]);
});

test("the project's tsconfig.json sets the compiler options it names", async () => {
  const loose = "export function f(a) { return a; }\n";
  const strict = await project({ "a.ts": loose });
  expect(strict.diagnostics("a.ts").map((d) => d.code)).toEqual([7006]);
  const relaxed = await project({
    "a.ts": loose,
    "tsconfig.json": '{ "compilerOptions": { "strict": false } /* JSONC */ }',
  });
  expect(relaxed.diagnostics("a.ts")).toEqual([]);
});

test("JSX in a .tsx file", async () => {
  const p = await project({
    "app.tsx": 'export const App = () => <div className="x">hi</div>;\n',
  });
  // no React types: JSX elements are `any` through the default JSX namespace absence, reported once
  expect(p.symbols("app.tsx").map((s) => s.name)).toEqual(["App"]);
});

test("a file it does not have: nothing, never a throw", async () => {
  const p = await project();
  expect(p.symbols("nope.ts")).toEqual([]);
  expect(p.diagnostics("nope.ts")).toEqual([]);
  expect(p.completions("nope.ts", 0).entries).toEqual([]);
  expect(p.definition("nope.ts", 0)).toEqual([]);
});

test("a rename goes through the imports, and leaves a property its name", async () => {
  const lib = "export const size = 1;\nexport const box = { size };\n";
  const main = 'import { size } from "./lib";\nconst { length } = "a";\nuse({ size, length });\n';
  const p = await project({ "lib.ts": lib, "main.ts": main });
  const renamed = (path: string, offset: number) =>
    p
      .renames(path, offset)
      .map((r) => `${r.path}:${r.from} ${r.before ?? ""}*${r.after ?? ""}`)
      .sort();
  const all = [
    `lib.ts:${at(lib, "size =")} *`,
    `lib.ts:${at(lib, "size }")} size: *`,
    `main.ts:${at(main, "size }")} *`,
    `main.ts:${at(main, "size,")} size: *`,
  ].sort();
  expect(renamed("lib.ts", at(lib, "size ="))).toEqual(all);
  expect(renamed("main.ts", at(main, "size }"))).toEqual(all);
  expect(renamed("main.ts", at(main, "length }"))).toEqual(
    [
      `main.ts:${at(main, "length }")} length: *`,
      `main.ts:${main.lastIndexOf("length")} length: *`,
    ].sort(),
  );
  // a library's name stays
  expect(p.renames("main.ts", at(main, "use("))).toEqual([]);
});
