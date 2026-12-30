// The sidecar org.statewalker.build.l10n is complete (statewalker/statewalker-root#859): every
// text of the client half, the notifications, their setting and the menus, in French, German and Russian (whose
// plurals have their own forms). Read from its files: the sidecar depends on this fragment, not
// the other way round.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { NEW_PROJECT, NOTICES, TEXTS } from "../src/texts.js";

const SIDECAR = join(import.meta.dirname, "..", "src", "l10n");
const KEYS = [
  ...Object.keys(TEXTS),
  ...Object.keys(NOTICES),
  ...Object.keys(NEW_PROJECT),
  "menus.view.org.statewalker.build/show",
  "menus.file.org.statewalker.build/new-project",
  "menus.run.org.statewalker.build/build",
  "menus.run.org.statewalker.build/rebuild",
  "menus.run.org.statewalker.build/clean",
  "menus.system.workbench/statusbar.org.statewalker.build/show",
  // the declared errors and the view type's tab title (statewalker/statewalker-root#1011)
  "error.not-found",
  "error.no-builder",
  "error.several-projects",
  "error.bad-manifest",
  "error.not-a-name",
  "error.exists",
  "error.no-storage",
  "error.no-template",
  "views.problems",
  "settings.notify.title",
  "settings.notify.choices.toast",
  "settings.notify.choices.bell",
  "settings.notify.choices.off",
];
const PLURALS: Record<string, string[]> = {
  ru: ["notify.failed.few", "notify.failed.many", "notify.found.few", "notify.found.many"],
};

test.each(["fr", "de", "ru"])("%s has every key, and only those", (locale) => {
  const texts = JSON.parse(readFileSync(join(SIDECAR, `${locale}.json`), "utf8")) as Record<
    string,
    string
  >;
  expect(Object.keys(texts).sort()).toEqual([...KEYS, ...(PLURALS[locale] ?? [])].sort());
  for (const [key, text] of Object.entries(texts)) {
    expect(text.trim(), key).not.toBe("");
    // a placeholder of the English text is kept
    const english = (
      { ...NOTICES, "error.not-found": 'No project "{project}"' } as Record<string, string>
    )[key.replace(/\.(few|many)$/, ".other")];
    for (const name of english?.match(/\{\w+\}/g) ?? []) expect(text, key).toContain(name);
  }
});
