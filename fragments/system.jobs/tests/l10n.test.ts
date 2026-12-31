// The sidecar system.jobs.l10n is complete (statewalker/statewalker-root#880): every text of the
// client half, the starter's notifications and their setting, the menu and the views' tab titles, in French,
// German and Russian, each
// keeping the English text's placeholders. Read from its files: the sidecar depends on this
// fragment, not the other way round.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { ASKED, ENDED, FILES, TEXTS } from "../src/texts.js";

const SIDECAR = join(import.meta.dirname, "..", "src", "l10n");
const ENGLISH: Record<string, string> = { ...TEXTS, ...ASKED, ...ENDED, ...FILES };
const KEYS = [
  ...Object.keys(ENGLISH),
  "menus.view.system.jobs/show",
  "views.jobs",
  "views.job",
  "settings.notify.title",
  "settings.notify.choices.toast",
  "settings.notify.choices.bell",
  "settings.notify.choices.off",
  "settings.notify-done.title",
  "settings.notify-done.choices.toast",
  "settings.notify-done.choices.bell",
  "settings.notify-done.choices.off",
].sort();

test.each(["fr", "de", "ru"])("%s has every key, and only those", (locale) => {
  const texts = JSON.parse(readFileSync(join(SIDECAR, `${locale}.json`), "utf8")) as Record<
    string,
    string
  >;
  expect(Object.keys(texts).sort()).toEqual(KEYS);
  for (const [key, text] of Object.entries(texts)) {
    expect(text.trim(), key).not.toBe("");
    for (const name of ENGLISH[key]?.match(/\{\w+\}/g) ?? []) expect(text, key).toContain(name);
  }
});
