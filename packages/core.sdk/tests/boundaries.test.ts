// What the package's sources may import (statewalker-root#759, S2; ADR package-names-and-boundaries):
// - only its own modules and its declared packages: never the runtime, a host or an app;
// - src/access/ and src/files/ are folders of their own: the rest of the package imports neither,
//   and neither imports the other; ./files takes only the storage types from outside it;
// - @statewalker/webrun-biscuit, the cryptography, is imported by src/access/tokens.ts alone, so a
//   fragment that only refuses (`AuthError`) or reads path rules does not load it;
// - no import cycle at run time, and in access/ and files/ none in types either.

import { readdirSync, readFileSync } from "node:fs";
import { join, posix, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = resolve(import.meta.dirname, "../src");
const pkg = JSON.parse(readFileSync(resolve(import.meta.dirname, "../package.json"), "utf8"));
const declared = new Set(Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies }));

interface Import {
  spec: string;
  /** Erased by the compiler: `import type …`, or every name marked `type`. */
  type: boolean;
}
type Source = { path: string; imports: Import[] };

function importsOf(text: string): Import[] {
  return [
    ...text.matchAll(/^\s*(?:import|export)\s+(type\s+)?(?:([^"';]*?)\s*from\s*)?"([^"]+)";/gm),
  ].map(([, type, names, spec]) => {
    const named = /^\{([^}]*)\}$/.exec((names ?? "").trim())?.[1];
    const list = (named ?? "").split(",").flatMap((n) => n.trim() || []);
    return {
      spec: spec ?? "",
      type: Boolean(type) || (list.length > 0 && list.every((n) => n.startsWith("type "))),
    };
  });
}

const sources: Source[] = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((f) => f.endsWith(".ts"))
  .map((f) => ({
    path: relative(SRC, join(SRC, f)).split("\\").join("/"),
    imports: importsOf(readFileSync(join(SRC, f), "utf8")),
  }));

const packageOf = (spec: string) =>
  spec
    .split("/")
    .slice(0, spec.startsWith("@") ? 2 : 1)
    .join("/");
const targetOf = (path: string, spec: string) =>
  posix.join(posix.dirname(path), spec).replace(/\.js$/, ".ts");
const folderOf = (path: string) => (path.includes("/") ? (path.split("/")[0] ?? "") : "");

/** What breaks the boundaries, one line per import. */
function offences(all: Source[]): string[] {
  return all.flatMap(({ path, imports }) =>
    imports.flatMap(({ spec }) => {
      if (!spec.startsWith(".")) {
        if (!declared.has(packageOf(spec))) return [`${path} -> ${spec}: not declared`];
        if (spec === "@statewalker/webrun-biscuit" && path !== "access/tokens.ts")
          return [`${path} -> ${spec}: only access/tokens.ts`];
        return [];
      }
      const target = targetOf(path, spec);
      const [from, to] = [folderOf(path), folderOf(target)];
      if (target.startsWith("..") || !spec.endsWith(".js"))
        return [`${path} -> ${spec}: outside src/`];
      if (from === to || (from === "files" && target === "storage.ts")) return [];
      return [`${path} -> ${spec}: crosses a folder`];
    }),
  );
}

/** The import cycles among `all`, each as its modules in order. */
function cycles(all: Source[], withTypes: boolean): string[][] {
  const next = new Map(
    all.map((s) => [
      s.path,
      s.imports
        .filter((i) => i.spec.startsWith(".") && (withTypes || !i.type))
        .map((i) => targetOf(s.path, i.spec)),
    ]),
  );
  const found: string[][] = [];
  const done = new Set<string>();
  const visit = (path: string, trail: string[]) => {
    if (trail.includes(path)) {
      found.push(trail.slice(trail.indexOf(path)));
      return;
    }
    if (done.has(path)) return;
    for (const to of next.get(path) ?? []) visit(to, [...trail, path]);
    done.add(path);
  };
  for (const path of next.keys()) visit(path, []);
  return found;
}

const source = (path: string, spec: string, type = false): Source => ({
  path,
  imports: [{ spec, type }],
});

describe("the boundaries of the package's sources", () => {
  it("reads every folder", () => {
    expect([...new Set(sources.map((s) => folderOf(s.path)))].sort()).toEqual([
      "",
      "access",
      "files",
    ]);
  });

  it("hold in the sources", () => {
    expect(offences(sources)).toEqual([]);
  });

  it.each([
    ["registry.ts", "@statewalker/core.host", "not declared"],
    ["registry.ts", "./access/index.js", "crosses a folder"],
    ["files/backends.ts", "../access/index.js", "crosses a folder"],
    ["access/paths.ts", "../workspace.js", "crosses a folder"],
    ["access/errors.ts", "@statewalker/webrun-biscuit", "only access/tokens.ts"],
    ["access/paths.ts", "../../../core.host/src/index.js", "outside src/"],
  ])("fail when %s imports %s", (path, spec, message) => {
    expect(offences([source(path, spec)])).toEqual([expect.stringContaining(message)]);
  });

  it("have no import cycle at run time", () => {
    expect(cycles(sources, false)).toEqual([]);
  });

  it("have no import cycle in access/ and files/, types included", () => {
    expect(
      cycles(
        sources.filter((s) => folderOf(s.path) !== ""),
        true,
      ),
    ).toEqual([]);
  });

  it("find a planted cycle, and tell a type-only one", () => {
    const pair = (type: boolean) => [source("a.ts", "./b.js"), source("b.ts", "./a.js", type)];
    expect(cycles(pair(false), false)).toEqual([["a.ts", "b.ts"]]);
    expect(cycles(pair(true), false)).toEqual([]);
    expect(cycles(pair(true), true)).toEqual([["a.ts", "b.ts"]]);
  });
});
