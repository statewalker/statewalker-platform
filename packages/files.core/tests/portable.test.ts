// The package runs in browsers, workers and Node: its sources compile without the DOM library and
// without Node's types (tsconfig.json, so `pnpm typecheck` fails on any DOM or Node API), and
// import no `node:*` module nor a browser-only FilesApi backend.
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");

describe("portable sources", () => {
  it("compile without the DOM library and without Node's types", () => {
    const text = readFileSync(join(ROOT, "tsconfig.json"), "utf8");
    const { compilerOptions } = JSON.parse(text) as {
      compilerOptions: { lib: string[]; types: string[] };
    };
    expect(compilerOptions.lib.map((l) => l.toLowerCase())).toEqual(["esnext"]);
    expect(compilerOptions.types).toEqual([]);
  });

  it("import no node:* module and no browser-only backend", () => {
    const src = join(ROOT, "src");
    const imports = readdirSync(src)
      .filter((name) => name.endsWith(".ts"))
      .flatMap((name) =>
        [...readFileSync(join(src, name), "utf8").matchAll(/from\s*"([^"]+)"/g)].map(
          (m) => m[1] as string,
        ),
      );
    expect(imports.length).toBeGreaterThan(5);
    expect(imports.filter((s) => s.startsWith("node:") || s.includes("browser"))).toEqual([]);
  });
});
