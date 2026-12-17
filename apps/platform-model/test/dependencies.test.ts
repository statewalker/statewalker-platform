// The app lists only what it uses (statewalker-root#759, S12): its code, page and scripts name
// each dependency, or it is one of the tools its scripts run by path. What the platform's packages
// and fragments use, they declare themselves.

import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";

const root = resolve(import.meta.dirname, "..");

/** Run by their binaries, read for their types, or a test environment, never imported. */
const TOOLS = new Set([
  "@biomejs/biome",
  "jsdom",
  "@tailwindcss/cli",
  "@types/node",
  "@types/react",
  "@types/react-dom",
  "@types/ws",
  "typescript",
  "wrangler",
]);

const sources = ["apps", "src", "web", "scripts", "test"].flatMap((dir) => {
  try {
    return readdirSync(join(root, dir), { recursive: true, encoding: "utf8" })
      .filter((f) => /\.(tsx?|mjs|css|html)$/.test(f) && !f.startsWith("build/"))
      .map((f) => readFileSync(join(root, dir, f), "utf8"));
  } catch {
    return [];
  }
});
const text = [...sources, readFileSync(join(root, "vitest.config.ts"), "utf8")].join("\n");

test("every dependency of the app is used by the app", () => {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const listed = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  expect(listed.length).toBeGreaterThan(5);
  const unused = listed.filter(
    (name) =>
      !TOOLS.has(name) && !new RegExp(`["'\`]${name.replace(/[.]/g, "\\.")}(/|["'\`])`).test(text),
  );
  expect(unused).toEqual([]);
});
