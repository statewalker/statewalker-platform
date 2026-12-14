// The import rule between fragments: a fragment imports another fragment's `api.ts` only, and an
// `api.ts` holds types and tokens (it imports only the platform's model and a2ui, other api.ts
// files, and packages for their types). The page (web/) and apps/ follow the same rule.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { expect, test } from "vitest";

const root = resolve(import.meta.dirname, "..");

const files = (dir: string): string[] =>
  readdirSync(join(root, dir), { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".ts"))
    .map((f) => join(dir, f));

/** Every relative import of a file, as a path from the root, with whether it is type-only. */
const importsOf = (file: string) =>
  [
    // `import … from`, `export … from` and side-effect `import "…"`, over several lines too
    ...readFileSync(join(root, file), "utf8").matchAll(
      /^(?:import|export) (type )?(?:[^"]*?from )?"(\.[^"]+)"/gms,
    ),
  ].map((m) => ({
    typeOnly: !!m[1],
    path: relative(root, resolve(root, dirname(file), m[2])),
  }));

const fragmentOf = (path: string) => path.match(/^fragments\/([^/]+)\//)?.[1];

test("fragments, apps and the page import other fragments through their api.ts only", () => {
  const offences: string[] = [];
  for (const file of [...files("fragments"), ...files("web"), ...files("apps")]) {
    const own = fragmentOf(file);
    for (const { path } of importsOf(file)) {
      const other = fragmentOf(path);
      if (other && other !== own && !path.endsWith("/api.ts") && !file.startsWith("apps/catalog"))
        offences.push(`${file} -> ${path}`);
    }
  }
  expect(offences).toEqual([]);
});

test("an api.ts imports only the platform's types and tokens and other api.ts files", () => {
  const allowed =
    /^(src\/model\/tokens\.ts|src\/model\/json-schema\.ts|src\/a2ui\/|src\/storage\/files-backends\.ts|fragments\/[^/]+\/api\.ts)/;
  const offences: string[] = [];
  for (const file of files("fragments").filter((f) => f.endsWith("/api.ts")))
    for (const { path, typeOnly } of importsOf(file))
      if (!allowed.test(path) || (path.startsWith("src/storage/") && !typeOnly))
        offences.push(`${file} -> ${path}`);
  expect(offences).toEqual([]);
});

// The module split (statewalker-root#759, step S0): packages cannot import each other in a cycle,
// so the model names only its own types, and fragments' contracts form no cycle.

test("src/model imports only itself (and packages)", () => {
  const offences = files("src/model").flatMap((file) =>
    importsOf(file)
      .filter(({ path }) => !path.startsWith("src/model/"))
      .map(({ path }) => `${file} -> ${path}`),
  );
  expect(offences).toEqual([]);
});

test("fragments' imports of each other form no cycle", () => {
  const edges = new Map<string, Set<string>>();
  for (const file of files("fragments")) {
    const own = fragmentOf(file);
    if (!own) continue;
    for (const { path } of importsOf(file)) {
      const other = fragmentOf(path);
      if (other && other !== own) edges.set(own, (edges.get(own) ?? new Set()).add(other));
    }
  }
  const cycles: string[] = [];
  const reach = (from: string, to: string, seen = new Set<string>()): boolean => {
    for (const n of edges.get(from) ?? []) {
      if (n === to) return true;
      if (seen.has(n)) continue;
      seen.add(n);
      if (reach(n, to, seen)) return true;
    }
    return false;
  };
  for (const [a, outs] of edges)
    for (const b of outs) if (reach(b, a)) cycles.push(`${a} <-> ${b}`);
  expect(cycles).toEqual([]);
});
