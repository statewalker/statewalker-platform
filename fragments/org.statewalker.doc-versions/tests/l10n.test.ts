// The sidecar org.statewalker.doc-versions.l10n is complete (statewalker/statewalker-root#863):
// every text of the client half, the menu and the settings, in French, German and Russian. Read
// from its files: the sidecar depends on this fragment, not the other way round.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { TEXTS } from "../src/texts.js";

const SIDECAR = join(import.meta.dirname, "..", "..", "org.statewalker.doc-versions.l10n", "src");
const KEYS = [
  ...Object.keys(TEXTS),
  "menus.system.explorer/context.org.statewalker.doc-versions/show",
  "settingsGroups.doc-versions.title",
  "settings.auto.title",
  "settings.auto.description",
  "settings.keep.title",
  "settings.keep.description",
  ...["10", "50", "100", "500", "all"].map((v) => `settings.keep.choices.${v}`),
].sort();

test.each(["fr", "de", "ru"])("%s has every key, and only those", (locale) => {
  const texts = JSON.parse(readFileSync(join(SIDECAR, `${locale}.json`), "utf8")) as Record<
    string,
    string
  >;
  expect(Object.keys(texts).sort()).toEqual(KEYS);
  for (const [key, text] of Object.entries(texts)) expect(text.trim(), key).not.toBe("");
});
