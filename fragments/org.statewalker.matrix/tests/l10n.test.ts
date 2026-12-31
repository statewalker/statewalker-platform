// The sidecar org.statewalker.matrix.l10n is complete: every text the fragment asks
// (`ctx.t("<key>", …)`) and the keys its contributions derive (its menu item, its view's tab, its
// settings and their group), in de, fr and ru.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const SRC = join(import.meta.dirname, "..", "src");
const SIDECAR = join(SRC, "l10n");
const asked = readdirSync(SRC)
  .filter((f) => f.endsWith(".ts"))
  .flatMap((f) => [...readFileSync(join(SRC, f), "utf8").matchAll(/\bt\(\s*"([^"]+)"/g)])
  .map((m) => m[1] as string);
const KEYS = [
  ...new Set([
    ...asked,
    "menus.view.org.statewalker.matrix/show",
    "views.matrix",
    "settingsGroups.org.statewalker.matrix/matrix.title",
    "settings.client.title",
    "settings.client.description",
    "settings.homeserver.title",
    "settings.homeserver.description",
  ]),
].sort();

test.each(["fr", "de", "ru"])("%s has every key, and only those", (locale) => {
  const texts = JSON.parse(readFileSync(join(SIDECAR, `${locale}.json`), "utf8")) as Record<
    string,
    string
  >;
  // the help pages are checked with every fragment's (the repository's tests/help.test.ts)
  const own = Object.keys(texts).filter((key) => !key.startsWith("help."));
  expect(own.sort()).toEqual(KEYS);
  for (const [key, text] of Object.entries(texts)) expect(text.trim(), key).not.toBe("");
});
