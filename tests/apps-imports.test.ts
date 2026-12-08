// The apps share their build, launch configurations and boot through @statewalker/app-shell.node
// and @statewalker/app-shell.browser, not through apps/notes' files (statewalker/statewalker-root#623):
// no source of another app imports a path into apps/notes, nor depends on its package.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");
const NOTES = join(ROOT, "apps", "notes");
const APPS = ["files", "assistant", "template"];
const SOURCE = /\.(?:[cm]?[jt]sx?|d\.mts|css|html)$/;
const SKIP = new Set(["node_modules", "dist", ".wrangler"]);

/** Every source file under `dir`, but dependencies and build output. */
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return SKIP.has(entry.name) ? [] : sources(path);
    return SOURCE.test(entry.name) ? [path] : [];
  });
}

/** The specifiers a source imports: static, dynamic, re-exported, CSS `@import`, `<script src>`. */
function specifiers(text: string): string[] {
  const found: string[] = [];
  const patterns = [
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
    expect(intoNotes(file, "./boot.js")).toBe(false);
    expect(intoNotes(file, "@statewalker/app-shell.browser/boot")).toBe(false);
  });

  for (const app of APPS) {
    it(`apps/${app}: no source imports a path into apps/notes`, () => {
      const dir = join(ROOT, "apps", app);
      const found = sources(dir).flatMap((file) =>
        specifiers(readFileSync(file, "utf8"))
          .filter((specifier) => intoNotes(file, specifier))
          .map((specifier) => `${relative(ROOT, file)}: ${specifier}`),
      );
      expect(found).toEqual([]);
    });

    it(`apps/${app}: its package does not depend on apps/notes`, () => {
      const manifest = JSON.parse(readFileSync(join(ROOT, "apps", app, "package.json"), "utf8"));
      const deps = { ...manifest.dependencies, ...manifest.devDependencies };
      expect(Object.keys(deps)).not.toContain("@statewalker/notes.app");
      expect(JSON.stringify(manifest.scripts)).not.toMatch(/\bnotes\//);
    });
  }
});
