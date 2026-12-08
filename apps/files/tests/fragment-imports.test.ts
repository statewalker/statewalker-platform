// Fragments reach each other only through commands and extension references, never through each
// other's sources (statewalker/statewalker-root#625): no file in one fragment folder refers to a
// path inside another. Shared code lives in packages (@statewalker/file-editor.view.react,
// @statewalker/files.core), bundled into each fragment that imports it.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { describe, expect, it } from "vitest";

const FRAGMENTS = resolve(import.meta.dirname, "..", "fragments");
const SOURCE = /\.(?:[cm]?[jt]sx?|css|html|jsonc?)$/;
const SKIP = new Set(["node_modules", "dist", ".wrangler"]);

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return SKIP.has(entry.name) ? [] : sources(path);
    return SOURCE.test(entry.name) ? [path] : [];
  });
}

/** The relative paths a source refers to: imports, re-exports, CSS `@import`/`@source`, JSON strings. */
export function relativeSpecifiers(text: string): string[] {
  const patterns = [
    /\bfrom\s*["'](\.{1,2}\/[^"']*)["']/g,
    /\bimport\s*\(\s*["'](\.{1,2}\/[^"']*)["']\s*\)/g,
    /^\s*import\s*["'](\.{1,2}\/[^"']*)["']/gm,
    /\brequire\s*\(\s*["'](\.{1,2}\/[^"']*)["']\s*\)/g,
    /\bnew\s+URL\s*\(\s*["'](\.{1,2}\/[^"']*)["']/g,
    /@(?:import|source)\s+(?:url\()?["'](\.{1,2}\/[^"']*)["']/g,
    /["'](\.{1,2}\/[^"']*)["']/g,
  ];
  const found = new Set<string>();
  for (const pattern of patterns)
    for (const match of text.matchAll(pattern)) found.add(match[1] as string);
  return [...found];
}

/** The fragment folder `path` lies in, or undefined outside every fragment. */
function fragmentOf(path: string): string | undefined {
  const rest = relative(FRAGMENTS, path);
  if (rest.startsWith("..") || rest === "") return undefined;
  return rest.split(sep)[0];
}

/** `file:specifier` for every reference from one fragment's folder into another's. */
export function crossings(files: Iterable<[string, string]>): string[] {
  const found: string[] = [];
  for (const [file, text] of files) {
    const own = fragmentOf(file);
    for (const specifier of relativeSpecifiers(text)) {
      const target = fragmentOf(resolve(dirname(file), specifier));
      if (target !== undefined && target !== own)
        found.push(`${relative(FRAGMENTS, file)}: ${specifier}`);
    }
  }
  return found;
}

describe("fragment imports", () => {
  it("no fragment refers to another fragment's files", () => {
    const files = sources(FRAGMENTS).map(
      (file) => [file, readFileSync(file, "utf8")] as [string, string],
    );
    expect(files.length).toBeGreaterThan(20);
    expect(crossings(files)).toEqual([]);
  });

  it("catches imports, re-exports, CSS and JSON references across fragments", () => {
    const a = join(FRAGMENTS, "markdown", "client", "index.tsx");
    const css = join(FRAGMENTS, "markdown", "client", "index.css");
    const json = join(FRAGMENTS, "s3", "fragment.client.jsonc");
    expect(
      crossings([
        [a, 'import { x } from "../../text-editor/client/x.js";\nimport "./own.js";'],
        [a, 'export * from "../../files/client/seed.js";'],
        [a, 'const m = await import("../../s3/client/state.js");'],
        [css, '@source "../../text-editor/client";\n@import "./local.css";'],
        [json, '{ "module": "../files/client/index.js", "own": "./client/index.js" }'],
      ]),
    ).toEqual([
      "markdown/client/index.tsx: ../../text-editor/client/x.js",
      "markdown/client/index.tsx: ../../files/client/seed.js",
      "markdown/client/index.tsx: ../../s3/client/state.js",
      "markdown/client/index.css: ../../text-editor/client",
      "s3/fragment.client.jsonc: ../files/client/index.js",
    ]);
  });
});

describe("requires", () => {
  it("every editor and storage fragment requires the files fragment with a version range", () => {
    const files = "org.statewalker.fragment-files";
    const others = readdirSync(FRAGMENTS).filter((name) => name !== "files");
    expect(others.sort()).toEqual([
      "image-viewer",
      "markdown",
      "portable-text",
      "s3",
      "text-editor",
    ]);
    for (const name of others) {
      const text = readFileSync(join(FRAGMENTS, name, "fragment.jsonc"), "utf8");
      const manifest = JSON.parse(text.replace(/^\s*\/\/.*$/gm, "")) as {
        requires?: Record<string, string>;
      };
      expect(manifest.requires?.[files], name).toMatch(/^[\^~]\d+\.\d+\.\d+$/);
    }
  });
});
