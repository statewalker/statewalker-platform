// The sidecar org.statewalker.search.l10n is complete (statewalker/statewalker-root#862): every
// text of the fragment (its view, its tab, its declared errors) and its menu, in French, German
// and Russian. Read
// from its files: the sidecar depends on this fragment, not the other way round.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import * as api from "../src/api.js";

const SRC = join(import.meta.dirname, "..", "src");
const SIDECAR = join(import.meta.dirname, "..", "src", "l10n");
const asked = readdirSync(SRC)
  .filter((f) => f.endsWith(".ts"))
  .flatMap((f) => [...readFileSync(join(SRC, f), "utf8").matchAll(/\bt\(\s*"([^"]+)"/g)])
  .map((m) => m[1] as string);
// the codes of the errors its commands declare
const errors = Object.values(api).flatMap((token) =>
  typeof token === "object" && "errors" in token
    ? Object.keys(token.errors ?? {}).map((code) => `error.${code}`)
    : [],
);
const KEYS = [
  ...new Set([
    ...asked,
    "commands.search.title",
    "commands.find-similar.title",
    "commands.search-pattern.title",
    "menus.view.org.statewalker.search/show",
    // the view type's tab and the commands' declared errors, which the runtime translates
    "views.view",
    "menus.settings.org.statewalker.search/show-indexes",
    "views.search-result",
    "views.find-similar-result",
    "views.search-pattern-result",
    "views.indexes",
    // the settings and their group
    "settingsGroups.search.title",
    "settings.meaning.title",
    "settings.meaning.description",
    "settings.meaning.lacks",
    "help.search.title",
    "help.search.text",
    "help.search.keywords",
    "settings.parts.title",
    "settings.parts.description",
    ...errors,
  ]),
].sort();

test.each(["fr", "de", "ru"])("%s has every key, and only those", (locale) => {
  const texts = JSON.parse(readFileSync(join(SIDECAR, `${locale}.json`), "utf8")) as Record<
    string,
    string
  >;
  expect(Object.keys(texts).sort()).toEqual(KEYS);
  for (const [key, text] of Object.entries(texts)) expect(text.trim(), key).not.toBe("");
});
