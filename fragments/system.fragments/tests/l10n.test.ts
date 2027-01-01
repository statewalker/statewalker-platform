// The sidecar system.fragments.l10n is complete: every text the fragment asks (`ctx.t("<key>", …)`)
// and the keys its contributions derive (its menu item, its tab), in de, fr and ru.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const SRC = join(import.meta.dirname, "..", "src");
const asked = readdirSync(SRC)
  .filter((f) => f.endsWith(".ts"))
  .flatMap((f) => [
    ...readFileSync(join(SRC, f), "utf8").matchAll(/\bt\(\s*"([^"]+)",\s*"([^"]+)"/g),
  ])
  .map((m) => [m[1], m[2]] as [string, string]);
const ENGLISH = new Map(asked);
const KEYS = [
  ...ENGLISH.keys(),
  "keywords.system.fragments/show",
  "menus.settings.system.fragments/show",
  "views.fragments",
].sort();

test.each(["fr", "de", "ru"])("%s has every key, only those, and their parameters", (locale) => {
  const texts = JSON.parse(readFileSync(join(SRC, "l10n", `${locale}.json`), "utf8")) as Record<
    string,
    string
  >;
  expect(Object.keys(texts).sort()).toEqual(KEYS);
  for (const [key, text] of Object.entries(texts)) {
    expect(text.trim(), key).not.toBe("");
    for (const name of ENGLISH.get(key)?.match(/\{\w+\}/g) ?? []) expect(text, key).toContain(name);
  }
});
