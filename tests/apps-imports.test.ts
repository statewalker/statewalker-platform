// The apps share their build, launch configurations and boot through @statewalker/app-shell.node
// and @statewalker/app-shell.browser, not through apps/notes' files (statewalker/statewalker-root#623):
// no source of another app, nor of the app-shell packages they import, refers to a path into
// apps/notes, nor depends on its package.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");
const NOTES = join(ROOT, "apps", "notes");
/** The apps that must not reach apps/notes, and the shared packages they import (re-exports). */
const DIRS = [
  "apps/files",
  "apps/assistant",
  "apps/template",
  "packages/app-shell.browser",
  "packages/app-shell.node",
];
const SOURCE = /\.(?:[cm]?[jt]sx?|d\.mts|css|html|jsonc?)$/;
const SKIP = new Set(["node_modules", "dist", ".wrangler"]);

/** Every source file under `dir`, but dependencies and build output. */
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return SKIP.has(entry.name) ? [] : sources(path);
    return SOURCE.test(entry.name) ? [path] : [];
  });
}

/**
 * The specifiers a source refers to: static, dynamic, re-exported, `require`, `new URL`, CSS
 * `@import`, `<script src>`; in JSON (tsconfig `extends`/`paths`, manifests' module references)
 * every relative string.
 */
function specifiers(text: string, json = false): string[] {
  const found: string[] = [];
  const patterns = json
    ? [/["'](\.{1,2}\/[^"']*)["']/g]
    : [
        /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g,
        /\bnew\s+URL\s*\(\s*["']([^"']+)["']/g,
        /\bfrom\s*["']([^"']+)["']/g,
        /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
        /^\s*import\s*["']([^"']+)["']/gm,
        /@import\s+(?:url\()?["']([^"']+)["']/g,
        /\bsrc\s*=\s*["']([^"']+)["']/g,
      ];
  for (const pattern of patterns) for (const match of text.matchAll(pattern)) found.push(match[1]);
  return found;
}

/** Whether `specifier`, imported from `file`, reaches into apps/notes. */
function intoNotes(file: string, specifier: string): boolean {
  if (specifier === "@statewalker/notes.app" || specifier.startsWith("@statewalker/notes.app/"))
    return true;
  if (!specifier.startsWith(".")) return false;
  const target = resolve(dirname(file), specifier);
  return target === NOTES || target.startsWith(`${NOTES}${sep}`);
}

describe("apps import nothing from apps/notes", () => {
  it("finds an import into apps/notes when there is one", () => {
    const file = join(ROOT, "apps", "files", "src", "main.tsx");
    const text =
      'import { boot } from "../../notes/src/boot.js";\nawait import("../../notes/x.js");';
    expect(specifiers(text).filter((s) => intoNotes(file, s))).toHaveLength(2);
    const other =
      'const m = require("../../notes/scripts/x.mjs");\nconst u = new URL("../../notes/a.css", import.meta.url);';
    expect(specifiers(other).filter((s) => intoNotes(file, s))).toHaveLength(2);
    const tsconfig = join(ROOT, "apps", "files", "tsconfig.json");
    expect(
      specifiers('{ "extends": "../notes/tsconfig.json" }', true).filter((s) =>
        intoNotes(tsconfig, s),
      ),
    ).toHaveLength(1);
    expect(intoNotes(file, "./boot.js")).toBe(false);
    expect(intoNotes(file, "@statewalker/app-shell.browser/boot")).toBe(false);
  });

  for (const where of DIRS) {
    it(`${where}: no source refers to a path into apps/notes`, () => {
      const dir = join(ROOT, where);
      const found = sources(dir).flatMap((file) =>
        specifiers(readFileSync(file, "utf8"), /\.jsonc?$/.test(file))
          .filter((specifier) => intoNotes(file, specifier))
          .map((specifier) => `${relative(ROOT, file)}: ${specifier}`),
      );
      expect(found).toEqual([]);
    });

    it(`${where}: its package does not depend on apps/notes`, () => {
      const manifest = JSON.parse(readFileSync(join(ROOT, where, "package.json"), "utf8"));
      const deps = { ...manifest.dependencies, ...manifest.devDependencies };
      expect(Object.keys(deps)).not.toContain("@statewalker/notes.app");
      expect(JSON.stringify(manifest.scripts)).not.toMatch(/\bnotes\//);
    });
  }
});
