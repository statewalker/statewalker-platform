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
    ...["bad-source", "many-sources", "no-source"],
    "has-data",
    "no-file",
    "nobody-to-ask",
  ].map((c) => `error.${c}`),
  ...["scripts", "api", "answers", "digest"].flatMap((name) => [
    `template.${name}.title`,
    `template.${name}.description`,
  ]),
  "views.scripts",
  "views.data",
  "views.access",
  "settingsGroups.scripts.title",
  ...Object.entries({
    seconds: ["10", "60", "300"],
    minutes: ["1", "5", "15", "60"],
    lines: ["200", "1000", "5000"],
    days: ["3", "10", "30"],
  }).flatMap(([key, values]) => [
    `settings.${key}.title`,
    ...values.map((value) => `settings.${key}.choices.${value}`),
  ]),
];

test.each(Object.entries({ de, fr, ru }))("%s has every key, and only those", (_, texts) => {
  // the help pages are checked with every fragment's (the repository's tests/help.test.ts)
  const own = Object.keys(texts).filter((key) => !key.startsWith("help."));
  expect(own.sort()).toEqual([...KEYS].sort());
  for (const [key, text] of Object.entries(texts)) {
    expect(text.trim(), key).not.toBe("");
    const english = (TEXTS as Record<string, string>)[key];
    for (const name of english?.match(/\{\w+\}/g) ?? []) expect(text, key).toContain(name);
  }
});
