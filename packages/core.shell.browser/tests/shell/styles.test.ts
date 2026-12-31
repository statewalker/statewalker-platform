/// <reference types="node" />
// @vitest-environment node
// The page's styles every application imports (src/styles.css, statewalker-platform#338): what it
// scans and imports exists, from this package, so an application's page keeps the renderer's
// classes and the shadcn tokens. Tailwind skips a missing `@source` silently, and the page loses
// that folder's classes (the gate of statewalker-platform#280).

import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, test } from "vitest";

const file = new URL("../../src/styles.css", import.meta.url);
const css = readFileSync(file, "utf8");

const sources = [...css.matchAll(/^@source "([^"*]+)[^"]*";/gm)].map((m) => m[1] ?? "");
/** The folders of other packages, as this workspace links them inside the package's folder. */
const NESTED = "../node_modules/@statewalker/";
/** The same folders as npm and pnpm install them: beside the package's own folder. */
const SIBLING = "../../";

test("every folder the page's styles scan exists", () => {
  expect(sources.length).toBeGreaterThan(1);
  const here = sources.filter((s) => !s.startsWith(SIBLING));
  expect(here.filter((s) => !existsSync(new URL(s, file)))).toEqual([]);
});

// Installed from npm, a dependency is a sibling folder and the workspace's path finds nothing
// (statewalker/statewalker-platform#574).
test("a dependency's folder is scanned where an installed package has it too", () => {
  const nested = sources.filter((s) => s.startsWith(NESTED)).map((s) => s.slice(NESTED.length));
  const sibling = sources.filter((s) => s.startsWith(SIBLING)).map((s) => s.slice(SIBLING.length));
  expect(nested).toContain("webrun-views-react/src");
  expect(sibling).toEqual(nested);
});

test("every stylesheet it imports resolves from this package", () => {
  const require = createRequire(file);
  const imports = [...css.matchAll(/^@import "([^"]+)";/gm)].map((m) => m[1] ?? "");
  expect(imports).toEqual([
    "dockview-react/dist/styles/dockview.css",
    "@statewalker/core.ui.view-shadcn/styles",
    "@statewalker/core.ui.view-shadcn/theme.css",
  ]);
  for (const spec of imports) expect(() => require.resolve(spec)).not.toThrow();
});

test("it holds the shadcn tokens, light and dark, and the editors' colours", () => {
  for (const token of ["--background", "--sidebar", "--sw-code-keyword"])
    expect(css).toContain(token);
  expect(css).toContain(".dark {");
});

// A brand without a style gives the documents' colours alone: its bars follow them, as they did before
// bars had colours of their own (statewalker/statewalker-root#1211).
test("the bars' colours are the documents' until a brand gives others, light and dark", () => {
  const block = (selector: string) =>
    css.slice(css.indexOf(`\n${selector} {`)).split("\n}")[0] ?? "";
  for (const theme of [":root", ".dark"])
    for (const name of ["foreground", "border"])
      expect(block(theme), theme).toContain(`--sidebar-${name}: var(--${name});`);
  const taken = [...css.matchAll(/^ {2}--([\w-]+): var\(--sidebar-([\w-]+)\);/gm)].map((m) => m[2]);
  for (const name of ["selected", "card", "muted-foreground", "primary", "input", "destructive"]) {
    expect(taken).toContain(name);
    expect(block(":root")).toContain(`--sidebar-${name}: var(--${name});`);
  }
});

// Right-to-left (statewalker/statewalker-root#914): a rich-text list's markers sit in the gutter
// by a shift along the line, `translateX(-1.65em)`, physical by nature. Under rtl every marker
// that gets it must get the opposite one, or it is drawn over its item's text (gate pass 1, H2 of
// statewalker-platform#472).
test("every rich-text list marker shifted into the gutter is shifted the other way under rtl", () => {
  const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].map((m) => ({
    selectors: (m[1] ?? "").split(",").map((s) => s.trim()),
    body: m[2] ?? "",
  }));
  const shifted = rules
    .filter((r) => r.body.includes("translateX(-1.65em)"))
    .flatMap((r) => r.selectors);
  const mirrored = rules
    .filter((r) => r.body.includes("translateX(1.65em)"))
    .flatMap((r) => r.selectors);
  expect(shifted.length).toBeGreaterThan(0);
  expect(shifted.map((s) => s.replace("::before", ":dir(rtl)::before"))).toEqual(mirrored);
});
