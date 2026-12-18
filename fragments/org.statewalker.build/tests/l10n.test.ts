// The sidecar org.statewalker.build.l10n is complete (statewalker/statewalker-root#859): every
// text of the client half, the notifications and the menus, in French, German and Russian (whose
// plurals have their own forms). Read from its files: the sidecar depends on this fragment, not
// the other way round.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { NOTICES, TEXTS } from "../src/texts.js";

const SIDECAR = join(import.meta.dirname, "..", "..", "org.statewalker.build.l10n", "src");
const KEYS = [
  ...Object.keys(TEXTS),
  ...Object.keys(NOTICES),
  "menus.view.org.statewalker.build/show",
  "menus.system.workbench/statusbar.org.statewalker.build/show",
];
const PLURALS: Record<string, string[]> = { ru: ["notify.failed.few", "notify.failed.many"] };

test.each(["fr", "de", "ru"])("%s has every key, and only those", (locale) => {
  const texts = JSON.parse(readFileSync(join(SIDECAR, `${locale}.json`), "utf8")) as Record<
    string,
    string
  >;
  expect(Object.keys(texts).sort()).toEqual([...KEYS, ...(PLURALS[locale] ?? [])].sort());
  for (const [key, text] of Object.entries(texts)) {
    expect(text.trim(), key).not.toBe("");
    // a placeholder of the English text is kept
    const english = (NOTICES as Record<string, string>)[key.replace(/\.(few|many)$/, ".other")];
    for (const name of english?.match(/\{\w+\}/g) ?? []) expect(text, key).toContain(name);
  }
});
