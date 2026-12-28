// The protected texts that are on screen (statewalker/statewalker-root#916; ADR
// rtl-and-white-labelling, decision 6): every vault, access and grant text the page and the
// chrome's fragments ask for is protected, so no application rewords it. Gate pass 1, H1: the
// File menu's "Lock Vault" and the explorer's "Grant Access" were missed by a rule that only
// matched whole key segments.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isProtectedKey } from "@statewalker/core.sdk";
import { expect, test } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..", "..");

/** The keys of the literal `t("key", …)` calls in `dir`'s sources (tests left out). */
function keysAsked(dir: string): string[] {
  const keys = new Set<string>();
  for (const name of readdirSync(dir, { recursive: true }) as string[]) {
    if (!/\.tsx?$/.test(name) || name.includes(".test.")) continue;
    for (const m of readFileSync(join(dir, name), "utf8").matchAll(/\bt\(\s*"([^"]+)"/g))
      keys.add(m[1] as string);
  }
  return [...keys];
}

test("every vault text the page asks for is protected", () => {
  const page = join(ROOT, "packages/core.shell.browser/src");
  // the page's own texts are its workbench's `page.*` keys (workbench.tsx `useT`)
  const vault = keysAsked(page)
    .filter((k) => /vault/i.test(k))
    .map((k) => `page.${k.replace(/^page\./, "")}`);
  expect(vault).toContain("page.vault.unlockTitle");
  expect(vault).toContain("page.menu.lockVault");
  expect(vault.filter((k) => !isProtectedKey(k))).toEqual([]);
});

test("every access text of the chrome's fragments is protected", () => {
  const asked = ["system.explorer", "system.s3", "system.workbench", "system.files"].flatMap((id) =>
    ["src", "client"].flatMap((part) => {
      try {
        return keysAsked(join(ROOT, "fragments", id, part));
      } catch {
        return [];
      }
    }),
  );
  // the sources are read (a renamed folder would leave nothing to check); none of these fragments
  // asks for access in words of its own now: a storage is reconnected, and the browser asks
  expect(asked).toEqual(expect.arrayContaining(["mounts.reconnect", "mounts.configure"]));
  const access = asked.filter((k) => /grant|access|permission|consent|vault/i.test(k));
  expect(access.filter((k) => !isProtectedKey(k))).toEqual([]);
});
