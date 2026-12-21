// The layering the package boundaries kept before core.access and core.edge merged into this
// package as its ./access and ./edge entries (statewalker/statewalker-root#948, ADR
// packaging-and-first-publish 4):
// - ./access (src/access/) is the bottom: it imports only @statewalker/webrun-biscuit, never the
//   rest of the package;
// - ./edge (src/edge/) sits on top: it imports ./access and the main entry, each through its
//   entry (src/access/index.ts, src/index.ts), never a cell's own file, ./page or ./testing;
// - nothing outside src/edge/ imports it, and the rest of the package reaches ./access through
//   its entry only.

import { readdirSync, readFileSync } from "node:fs";
import { join, posix, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = resolve(import.meta.dirname, "../src");

/** The packages each part may import besides node: built-ins and its own files. */
const EXTERNAL: Record<Part, (name: string) => boolean> = {
  access: (name) => name === "@statewalker/webrun-biscuit",
  edge: () => false,
  // the cells keep the dependencies of package.json; the rule here is only about ./edge and ./access
  main: () => true,
};

type Part = "access" | "edge" | "main";

/** A source file, by its path under src/ ("edge/edge.ts"), and what it imports. */
type Source = { path: string; imports: string[] };

const partOf = (path: string): Part =>
  path.startsWith("access/") ? "access" : path.startsWith("edge/") ? "edge" : "main";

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
        if (spec.startsWith("@statewalker/core.app-runtime"))
          out.push(`${path} imports its own package by name (${spec}): use a relative path`);
        else if (!EXTERNAL[part](spec)) out.push(`${path} (./${part}) imports ${spec}`);
        continue;
      }
      const target = posix.normalize(posix.join(posix.dirname(path), spec)).replace(/\.js$/, ".ts");
      const into = partOf(target);
      if (part === "access" && into !== "access")
        out.push(`${path} (./access) imports ${target}: ./access imports nothing of the package`);
      if (part === "edge" && into === "main" && target !== "index.ts")
        out.push(`${path} (./edge) imports ${target}: only the main entry, src/index.ts`);
      if (part !== "edge" && into === "edge")
        out.push(`${path} imports ${target}: nothing outside ./edge imports it`);
      if (part !== "access" && into === "access" && target !== "access/index.ts")
        out.push(`${path} imports ${target}: ./access only through its entry`);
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

describe("the layering of ./access, ./edge and the main entry", () => {
  const sources = sourcesUnder(SRC);

  it("reads every part of the package", () => {
    const parts = new Set(sources.map((s) => partOf(s.path)));
    expect([...parts].sort()).toEqual(["access", "edge", "main"]);
    expect(sources.find((s) => s.path === "edge/edge.ts")?.imports).toContain("../index.js");
  });

  it("holds in the sources", () => {
    expect(violations(sources)).toEqual([]);
  });

  it.each([
    ["access/tokens.ts", "../rpc.js", "./access imports nothing of the package"],
    ["access/tokens.ts", "../edge/index.js", "./access imports nothing of the package"],
    ["access/tokens.ts", "@statewalker/core.kernel", "(./access) imports @statewalker/core.kernel"],
    ["edge/edge.ts", "../runtime-cell.js", "only the main entry"],
    ["edge/edge.ts", "../page.js", "only the main entry"],
    ["edge/edge.ts", "../access/tokens.js", "./access only through its entry"],
    ["edge/edge.ts", "@statewalker/core.kernel", "(./edge) imports @statewalker/core.kernel"],
    ["edge/edge.ts", "@statewalker/core.app-runtime", "its own package by name"],
    ["runtime-cell.ts", "./edge/index.js", "nothing outside ./edge imports it"],
    ["index.ts", "./edge/peer.js", "nothing outside ./edge imports it"],
    ["jobs.ts", "./access/paths.js", "./access only through its entry"],
  ])("fails when %s imports %s", (path, spec, message) => {
    const found = violations([{ path, imports: [spec] }]);
    expect(found.some((line) => line.includes(message))).toBe(true);
  });

  it("allows what each part may import", () => {
    expect(
      violations([
        { path: "access/tokens.ts", imports: ["@statewalker/webrun-biscuit", "./paths.js"] },
        { path: "edge/edge.ts", imports: ["../access/index.js", "../index.js", "./mcp.js"] },
        { path: "jobs.ts", imports: ["./access/index.js", "@statewalker/core.kernel"] },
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
