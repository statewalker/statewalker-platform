#!/usr/bin/env node
// Only a package whose aspect starts with `view-` may use React (`core.ui.view-shadcn`: the name
// decides, not the folder; statewalker-root ADR 2026-12-19-packaging-and-first-publish, decision
// 2), and the page's shell, `core.shell.browser`, which is named for where it runs: there, only its
// `src/shell/`, `src/index.ts` and tests, never `src/connection/` or `src/vault/`
// (statewalker-root ADR 2026-12-22-package-names-and-boundaries). Every other package in packages/ is UI-free and isomorphic. Biome's noRestrictedImports refuses
// React imports there; this script refuses the ways React enters without an import: .tsx/.jsx
// files (JSX under the automatic runtime), a tsconfig `jsx` option, and React in a package.json.
// A core fragment's src/ is React-free too (its client half is in client/, which may use React,
// so its package.json and tsconfig may name React): there, only .tsx/.jsx files are refused.
//
// Usage: `node scripts/check-no-react.mjs` (part of `lint:check`). Exit 0 when clean, 1 otherwise.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const PACKAGES = join(ROOT, "packages");
const FRAGMENTS = join(ROOT, "fragments");
const REACT_PACKAGES = new Set(["react", "react-dom", "@types/react", "@types/react-dom"]);
const DEPENDENCY_FIELDS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
];
const SKIP = new Set(["node_modules", "dist", "dist-browser", ".turbo"]);

/** The packages that use React without a `view-` aspect, and their folders that may not. */
const SHELLS = { "core.shell.browser": ["src/connection", "src/vault"] };

const problems = [];
const where = (file) => relative(ROOT, file);

function readJson(file) {
  try {
    // tsconfig files may carry comments and trailing commas.
    const text = readFileSync(file, "utf8")
      .replace(/\/\*[\s\S]*?\*\/|(^|[^:"])\/\/.*$/gm, "$1")
      .replace(/,(\s*[}\]])/g, "$1");
    return JSON.parse(text);
  } catch (error) {
    problems.push(`${where(file)}: cannot be read as JSON (${error.message})`);
    return undefined;
  }
}

/** JSX files under `dir`, recursively. */
function walkJsx(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkJsx(full);
    else if (/\.(tsx|jsx)$/.test(entry.name))
      problems.push(`${where(full)}: JSX file in a fragment's src/`);
  }
}

function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else if (/\.(tsx|jsx)$/.test(entry.name)) {
      problems.push(`${where(full)}: JSX file in a UI-free package`);
    } else if (/^tsconfig.*\.json$/.test(entry.name)) {
      const jsx = readJson(full)?.compilerOptions?.jsx;
      if (jsx !== undefined) problems.push(`${where(full)}: sets compilerOptions.jsx ("${jsx}")`);
    } else if (entry.name === "package.json") {
      const manifest = readJson(full) ?? {};
      for (const field of DEPENDENCY_FIELDS) {
        for (const name of Object.keys(manifest[field] ?? {})) {
          if (REACT_PACKAGES.has(name)) problems.push(`${where(full)}: ${field} lists ${name}`);
        }
      }
    }
  }
}

/**
 * Whether a package may use React: its aspect (the last segment of its unscoped name,
 * `@statewalker/{family}.{domain}[.{aspect}]`) starts with `view-`. The name comes from its
 * package.json, the folder's name when it has none.
 */
function mayUseReact(unscopedName) {
  const aspect = unscopedName.split(".").at(-1) ?? "";
  return unscopedName.includes(".") && aspect.startsWith("view-");
}

function unscopedNameOf(dir) {
  const manifest = join(dir, "package.json");
  const name = existsSync(manifest) ? readJson(manifest)?.name : undefined;
  return typeof name === "string" ? name.replace(/^@[^/]+\//, "") : basename(dir);
}

if (existsSync(PACKAGES)) {
  for (const entry of readdirSync(PACKAGES, { withFileTypes: true })) {
    if (!entry.isDirectory() || SKIP.has(entry.name)) continue;
    const dir = join(PACKAGES, entry.name);
    const name = unscopedNameOf(dir);
    if (SHELLS[name]) for (const folder of SHELLS[name]) walk(join(dir, folder));
    else if (!mayUseReact(name)) walk(dir);
  }
}
if (existsSync(FRAGMENTS)) {
  for (const entry of readdirSync(FRAGMENTS, { withFileTypes: true })) {
    const src = join(FRAGMENTS, entry.name, "src");
    if (entry.isDirectory() && existsSync(src)) walkJsx(src);
  }
}

if (problems.length > 0) {
  console.error(
    "React is allowed only in a package whose aspect starts with view-, in core.shell.browser's src/shell/ and in a fragment's client/:",
  );
  for (const problem of problems) console.error(`  ${problem}`);
  process.exit(1);
}
