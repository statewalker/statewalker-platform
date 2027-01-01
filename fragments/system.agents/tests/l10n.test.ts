// The sidecar system.agents.l10n is complete: every text the fragment asks (`ctx.t("<key>", …)`)
// and the keys its contributions derive (its menu item, its tab, its settings), in de, fr and ru.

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
  "menus.settings.system.agents/show-usage",
  "views.usage",
  "views.model-key",
  "settingsGroups.system.agents/model.title",
  "settingsGroups.system.agents/model.description",
  "settings.provider.choices.",
  "settings.provider.choices.anthropic",
  "settings.provider.choices.openai",
  ...["provider", "endpoint", "model", "fast-model", "monthly-tokens"].flatMap((key) => [
    `settings.${key}.title`,
    `settings.${key}.description`,
  ]),
].sort();

test.each(["fr", "de", "ru"])("%s has every key, only those, and their parameters", (locale) => {
  const texts = JSON.parse(readFileSync(join(SRC, "l10n", `${locale}.json`), "utf8")) as Record<
    string,
    string
  >;
  // the help pages are checked with every fragment's (the repository's tests/help.test.ts)
  const own = Object.keys(texts).filter((key) => !key.startsWith("help."));
  expect(own.sort()).toEqual(KEYS);
  for (const [key, text] of Object.entries(texts)) {
    expect(text.trim(), key).not.toBe("");
    for (const name of ENGLISH.get(key)?.match(/\{\w+\}/g) ?? []) expect(text, key).toContain(name);
  }
});
