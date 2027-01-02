// The sidecar has every text of the view, the file's menu, the errors and the help, in de, fr and ru.

import { expect, test } from "vitest";
import * as api from "../src/api.js";
import de from "../src/l10n/de.json" with { type: "json" };
import fr from "../src/l10n/fr.json" with { type: "json" };
import ru from "../src/l10n/ru.json" with { type: "json" };
import { TEXTS } from "../src/texts.js";

const errors = Object.assign(
  {},
  ...Object.values(api).map((c) => (c as { errors?: object } | undefined)?.errors),
) as Record<string, { description?: string }>;
const ENGLISH: Record<string, string> = {
  ...TEXTS,
  "action.query": "Query with SQL",
  "action.make": "New SQL Database from These Files",
  ...Object.fromEntries(
    Object.entries(errors).map(([code, { description = "" }]) => [`error.${code}`, description]),
  ),
  "commands.query.title": "Query Files with SQL",
  "commands.tables.title": "Tables of Data Files",
  "commands.databases.title": "Databases and Data Files",
  "commands.save.title": "Save a SQL Answer as a File",
  "views.query-result": "Query Files with SQL",
  "help.sql.title": "",
  "help.sql.text": "",
  "help.sql.keywords": "",
};

test.each(Object.entries({ de, fr, ru }))("%s has every key, and only those", (_, texts) => {
  expect(Object.keys(texts).sort()).toEqual(Object.keys(ENGLISH).sort());
  for (const [key, text] of Object.entries(texts)) {
    expect(text.trim(), key).not.toBe("");
    for (const name of ENGLISH[key]?.match(/\{\w+\}/g) ?? []) expect(text, key).toContain(name);
  }
});
