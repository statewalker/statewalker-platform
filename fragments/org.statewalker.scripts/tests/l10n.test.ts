// The sidecar has every text of the view, the menus, the errors and the setting, in de, fr and ru.

import { expect, test } from "vitest";
import * as api from "../src/api.js";
import de from "../src/l10n/de.json" with { type: "json" };
import fr from "../src/l10n/fr.json" with { type: "json" };
import ru from "../src/l10n/ru.json" with { type: "json" };
import { TEXTS } from "../src/texts.js";

const KEYS = [
  ...Object.keys(TEXTS),
  `menus.view.${api.ShowScripts.id}`,
  `menus.view.${api.ShowData.id}`,
  `menus.view.${api.ShowAccess.id}`,
  `menus.run.${api.RunFile.id}`,
  ...[
    "not-found",
    "not-built",
    "no-script",
    "off",
    "none",
    "no-run",
    "writes",
    "bad-sql",
    "no-version",
    "no-schedule",
    "bad-schedule",
    "not-used",
    "bad-manifest",
    "no-blob",
    ...["locked", "still-locked", "too-many", "no-variable", "bad-folder", "not-offered"],
  ].map((c) => `error.${c}`),
  "views.scripts",
  "views.data",
  "views.access",
  "settingsGroups.scripts.title",
  "settings.seconds.title",
  ...["10", "60", "300"].map((value) => `settings.seconds.choices.${value}`),
];

test.each(Object.entries({ de, fr, ru }))("%s has every key, and only those", (_, texts) => {
  expect(Object.keys(texts).sort()).toEqual([...KEYS].sort());
  for (const [key, text] of Object.entries(texts)) {
    expect(text.trim(), key).not.toBe("");
    const english = (TEXTS as Record<string, string>)[key];
    for (const name of english?.match(/\{\w+\}/g) ?? []) expect(text, key).toContain(name);
  }
});
