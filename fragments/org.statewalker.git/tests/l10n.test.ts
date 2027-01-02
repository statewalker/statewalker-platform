// The sidecar org.statewalker.git.l10n is complete (statewalker/statewalker-root#858): every text
// of the client half, the menu, the settings, the view's tab and every declared error, in French,
// German and Russian. Read from its
// files: the sidecar depends on this fragment, not the other way round.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import { BUNDLES, CONFIRM, FILES, TEXTS, TOKEN } from "../src/texts.js";

const SIDECAR = join(import.meta.dirname, "..", "src", "l10n");
const KEYS = [
  ...Object.keys(TEXTS),
  ...Object.keys(FILES),
  ...new Set([...Object.keys(TOKEN), ...Object.keys(CONFIRM), ...Object.keys(BUNDLES)]),
  "menus.view.org.statewalker.git/show",
  "settingsGroups.git.title",
  "settings.checkpoints.title",
  "settings.checkpoints.description",
  ...["changes", "colors", "branch"].flatMap((what) => [
    `settings.files-${what}.title`,
    `settings.files-${what}.description`,
  ]),
  "init.kept",
  "views.history",
  ...new Set(
    Object.values(api).flatMap((t) =>
      typeof t === "object" && t?.kind === "command"
        ? Object.keys((t as { errors?: object }).errors ?? {}).map((code) => `error.${code}`)
        : [],
    ),
  ),
].sort();

test.each(["fr", "de", "ru"])("%s has every key, and only those", (locale) => {
  const texts = JSON.parse(readFileSync(join(SIDECAR, `${locale}.json`), "utf8")) as Record<
    string,
    string
  >;
  expect(Object.keys(texts).sort()).toEqual(KEYS);
  for (const [key, text] of Object.entries(texts)) expect(text.trim(), key).not.toBe("");
});
