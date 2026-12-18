// The sidecar org.statewalker.git.l10n is complete (statewalker/statewalker-root#858): every text
// of the client half, the menu and the settings, in French, German and Russian. Read from its
// files: the sidecar depends on this fragment, not the other way round.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { TEXTS } from "../src/texts.js";

const SIDECAR = join(import.meta.dirname, "..", "..", "org.statewalker.git.l10n", "src");
const KEYS = [
  ...Object.keys(TEXTS),
  "menus.view.org.statewalker.git/show",
  "settingsGroups.git.title",
  "settings.checkpoints.title",
  "settings.checkpoints.description",
].sort();

test.each(["fr", "de", "ru"])("%s has every key, and only those", (locale) => {
  const texts = JSON.parse(readFileSync(join(SIDECAR, `${locale}.json`), "utf8")) as Record<
    string,
    string
  >;
  expect(Object.keys(texts).sort()).toEqual(KEYS);
  for (const [key, text] of Object.entries(texts)) expect(text.trim(), key).not.toBe("");
});
