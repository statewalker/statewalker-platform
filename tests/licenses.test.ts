// The licenses of what is installed (statewalker/statewalker-root#1302): the platform is MIT and is
// built only on packages whose license lets anyone use and sell what is made with them. A package
// under the GPL, AGPL, LGPL or SSPL, one with no free license and one that is sold are refused, by
// name, also as a dependency of a dependency. Of a choice ("MIT OR GPL-3.0") the free one counts.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";

const STORE = resolve(import.meta.dirname, "../node_modules/.pnpm");
/** What the lockfile names: pnpm leaves packages it no longer uses in its store for a while. */
const LOCKED = readFileSync(resolve(import.meta.dirname, "../pnpm-lock.yaml"), "utf8");

/** Licenses that ask nothing of the platform's own code. A file of an MPL package stays under the
 * MPL, and what uses it does not. */
const FREE = [
  /^MIT(-0)?$/,
  /^Apache( License)?([ -]2\.0)?$/i,
  /^BSD(-[23]-Clause)?$/,
  /^0BSD$/,
  /^ISC$/,
  /^MPL[ -]2\.0$/,
  // Boost's, as free as MIT; not the Business Source License, which is BUSL
  /^BSL-1\.0$/,
  /^BlueOak-1\.0\.0$/,
  /^CC0-1\.0$/,
  /^Unlicense$/,
  /^WTFPL$/,
  /^Zlib$/,
  /^(Python-2\.0|PSF-2\.0)$/,
  // fonts
  /^OFL-1\.1$/,
  /^LicenseRef-GUST-Font-License$/,
];

/** What is installed under another license, and the reason why it may be. (`node-liblzma`, LGPL, which
 * `just-bash` uses for xz archives when it is there, is left out by the root package.json's
 * `pnpm.overrides`.) */
const ALLOWED: readonly (readonly [name: RegExp, reason: string])[] = [
  // LGPL: the image library of `sharp`, which wrangler installs and CellB uses on Node when it is
  // there. It is a file of its own beside ours that Node loads; no build holds it.
  [/^@img\/sharp-libvips-/, "sharp's image library, loaded as a file of its own"],
];

/** Sold by their maker, or sending what it is used for to them, whatever their license says:
 * EigenPal's editors are free in their basic part only. */
const SOLD =
  /^@(docx|pptx)-editor\.dev\/(pro|editor-api|docx-to-pdf|pptx-to-pdf|telemetry)([-./]|$)/;

interface Installed {
  name: string;
  version: string;
  license?: unknown;
  licenses?: unknown;
}

/** The licenses a package names, old forms too: `{ type }`, and a list to choose from. */
function licenseOf({ license, licenses }: Installed): string {
  const one = (l: unknown): string =>
    typeof l === "string" ? l : ((l as { type?: string } | undefined)?.type ?? "");
  return Array.isArray(licenses) ? licenses.map(one).join(" OR ") : one(license ?? licenses);
}

/** Whether an SPDX expression leaves a free license to choose. */
function isFree(expression: string): boolean {
  const tokens = expression.match(/\(|\)|[^()\s]+/g) ?? [];
  let at = 0;
  const any = (): boolean => {
    let free = all();
    while (tokens[at] === "OR") {
      at++;
      free = all() || free;
    }
    return free;
  };
  const all = (): boolean => {
    let free = one();
    while (tokens[at] === "AND") {
      at++;
      free = one() && free;
    }
    return free;
  };
  const one = (): boolean => {
    if (tokens[at] === "(") {
      at++;
      const free = any();
      at++;
      return free;
    }
    // "MPL 2.0", and an exception ("WITH …"), which only adds permissions
    const words: string[] = [];
    while (at < tokens.length && !["(", ")", "OR", "AND"].includes(tokens[at] as string))
      words.push(tokens[at++] as string);
    const name = words.join(" ").replace(/ WITH .*/, "");
    return FREE.some((license) => license.test(name));
  };
  return any() && at === tokens.length;
}

/** What is wrong with a package; nothing when it may be used. */
function refused(installed: Installed): string | undefined {
  const { name, version } = installed;
  if (SOLD.test(name)) return `${name}@${version}: sold, not free`;
  const license = licenseOf(installed);
  if (isFree(license) || ALLOWED.some(([allowed]) => allowed.test(name))) return undefined;
  return `${name}@${version}: ${license || "no license"}`;
}

/** Every package pnpm installed from a registry. */
function installedPackages(): Installed[] {
  const found = new Map<string, Installed>();
  for (const entry of readdirSync(STORE)) {
    const modules = join(STORE, entry, "node_modules");
    if (!existsSync(modules)) continue;
    for (const first of readdirSync(modules)) {
      const names = first.startsWith("@")
        ? readdirSync(join(modules, first)).map((name) => `${first}/${name}`)
        : [first];
      for (const name of names) {
        const manifest = join(modules, name, "package.json");
        if (!existsSync(manifest)) continue;
        const read = JSON.parse(readFileSync(manifest, "utf8")) as Installed;
        const id = `${read.name}@${read.version}`;
        if (LOCKED.includes(`\n  ${id}:`) || LOCKED.includes(`\n  '${id}':`)) found.set(id, read);
      }
    }
  }
  return [...found.values()];
}

test("only packages under free licenses are installed", () => {
  const installed = installedPackages();
  expect(installed.length).toBeGreaterThan(500);
  expect(
    installed.map(refused).filter(Boolean),
    "each is under a license the platform may not build on: take another package, or, with a reason the platform's owner agrees to, name it in ALLOWED",
  ).toEqual([]);
});

test.each([
  ["a", "MIT OR GPL-3.0", true],
  ["a", "(GPL-2.0-only OR MIT)", true],
  ["a", "MIT AND GPL-3.0", false],
  ["a", "(MIT OR GPL-3.0) AND (ISC OR AGPL-3.0)", true],
  ["a", "GPL-3.0-or-later", false],
  ["a", "AGPL-3.0", false],
  ["a", "LGPL-2.1 OR SSPL-1.0", false],
  ["a", "BUSL-1.1", false],
  ["a", "UNLICENSED", false],
  ["a", "SEE LICENSE IN LICENSE.md", false],
  ["a", "", false],
  ["a", "Apache-2.0 WITH LLVM-exception", true],
  ["@docx-editor.dev/core", "Apache-2.0", true],
  ["@docx-editor.dev/pro", "Apache-2.0", false],
  ["@docx-editor.dev/docx-to-pdf", "Apache-2.0", false],
  ["@pptx-editor.dev/telemetry", "MIT", false],
])("%s under '%s' may be used: %s", (name, license, free) => {
  expect(refused({ name, version: "1.0.0", license }) === undefined).toBe(free);
});
