// The layering inside the package (statewalker/statewalker-root#948, ADR
// packaging-and-first-publish 4):
// - ./edge (src/edge/) sits on top: it imports the main entry through src/index.ts, never a cell's
//   own file, ./page or ./testing, and of other packages only @statewalker/core.sdk/access's
//   entries;
// - nothing outside src/edge/ imports it.
// Who may do what (./access) is @statewalker/core.sdk's, which this package's package.json keeps
// below it.

import { readdirSync, readFileSync } from "node:fs";
import { join, posix, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = resolve(import.meta.dirname, "../src");

/** The packages each part may import besides node: built-ins and its own files. */
const EXTERNAL: Record<Part, (name: string) => boolean> = {
  edge: (name) => /^@statewalker\/core\.sdk\/access(\/|$)/.test(name),
  // the cells keep the dependencies of package.json; the rule here is only about ./edge
  main: () => true,
};

type Part = "edge" | "main";

/** A source file, by its path under src/ ("edge/edge.ts"), and what it imports. */
type Source = { path: string; imports: string[] };

const partOf = (path: string): Part => (path.startsWith("edge/") ? "edge" : "main");

/** The import and export specifiers of a module's text, static and dynamic. */
function importsOf(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(/(?:^|[\s;])(?:import|export)\s[^"'`;]*?from\s*["']([^"']+)["']/g))
    found.add(m[1] as string);
  for (const m of text.matchAll(/(?:^|[\s;])import\s*["']([^"']+)["']/g)) found.add(m[1] as string);
  for (const m of text.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)) found.add(m[1] as string);
  return [...found];
}

/** What breaks the layering, one line per import. */
function violations(sources: Source[]): string[] {
  const out: string[] = [];
  for (const { path, imports } of sources) {
    const part = partOf(path);
    for (const spec of imports) {
      if (spec.startsWith("node:")) continue;
      if (!spec.startsWith(".")) {
        if (spec.startsWith("@statewalker/core.host"))
          out.push(`${path} imports its own package by name (${spec}): use a relative path`);
        else if (!EXTERNAL[part](spec)) out.push(`${path} (./${part}) imports ${spec}`);
        continue;
      }
      const target = posix.normalize(posix.join(posix.dirname(path), spec)).replace(/\.js$/, ".ts");
      const into = partOf(target);
      if (part === "edge" && into === "main" && target !== "index.ts")
        out.push(`${path} (./edge) imports ${target}: only the main entry, src/index.ts`);
      if (part !== "edge" && into === "edge")
        out.push(`${path} imports ${target}: nothing outside ./edge imports it`);
    }
  }
  return out;
}

function sourcesUnder(dir: string): Source[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && e.name.endsWith(".ts"))
    .map((e) => {
      const file = join(e.parentPath, e.name);
      const path = relative(dir, file).split("\\").join("/");
      return { path, imports: importsOf(readFileSync(file, "utf8")) };
    });
}

describe("the layering of ./edge and the main entry", () => {
  const sources = sourcesUnder(SRC);

  it("reads every part of the package", () => {
    const parts = new Set(sources.map((s) => partOf(s.path)));
    expect([...parts].sort()).toEqual(["edge", "main"]);
    expect(sources.find((s) => s.path === "edge/edge.ts")?.imports).toContain("../index.js");
  });

  it("holds in the sources", () => {
    expect(violations(sources)).toEqual([]);
  });

  it.each([
    ["edge/edge.ts", "../runtime-cell.js", "only the main entry"],
    ["edge/edge.ts", "../page.js", "only the main entry"],
    ["edge/edge.ts", "@statewalker/core.sdk", "(./edge) imports @statewalker/core.sdk"],
    ["edge/edge.ts", "@statewalker/core.host", "its own package by name"],
    ["runtime-cell.ts", "./edge/index.js", "nothing outside ./edge imports it"],
    ["index.ts", "./edge/mcp.js", "nothing outside ./edge imports it"],
  ])("fails when %s imports %s", (path, spec, message) => {
    const found = violations([{ path, imports: [spec] }]);
    expect(found.some((line) => line.includes(message))).toBe(true);
  });

  it("allows what each part may import", () => {
    expect(
      violations([
        { path: "edge/edge.ts", imports: ["../index.js", "./mcp.js"] },
        {
          path: "edge/edge.ts",
          imports: ["@statewalker/core.sdk/access", "@statewalker/core.sdk/access/tokens"],
        },
        { path: "jobs.ts", imports: ["@statewalker/core.sdk/access", "@statewalker/core.sdk"] },
      ]),
    ).toEqual([]);
  });

  it("finds static, re-exported, type-only and dynamic imports", () => {
    const text = [
      'import { a } from "./a.js";',
      'import type { B } from "./b.js";',
      'export * from "./c.js";',
      'export { d } from "./d.js";',
      'import "./e.js";',
      'const f = await import("./f.js");',
      "import {\n  g,\n  type H,\n} from './g.js';",
    ].join("\n");
    expect(importsOf(text).sort()).toEqual(
      ["./a.js", "./b.js", "./c.js", "./d.js", "./e.js", "./f.js", "./g.js"].sort(),
    );
  });
});
