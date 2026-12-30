// The sidecar org.statewalker.build-tests.l10n is complete: every text of the client half, the
// builder's name, the menus, the errors and the view's title, in French, German and Russian. Read
// from its files: the sidecar depends on this fragment, not the other way round.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { TEXTS } from "../src/texts.js";

const SIDECAR = join(import.meta.dirname, "..", "src", "l10n");
const KEYS = [
  ...Object.keys(TEXTS),
  "builder.title",
  "error.not-found",
  "menus.run.org.statewalker.build-tests/run",
  "menus.view.org.statewalker.build-tests/show",
  "views.tests",
];

test.each(["fr", "de", "ru"])("%s has every key, and only those", (locale) => {
  const texts = JSON.parse(readFileSync(join(SIDECAR, `${locale}.json`), "utf8")) as Record<
    string,
    string
  >;
  expect(Object.keys(texts).sort()).toEqual([...KEYS].sort());
  for (const [key, text] of Object.entries(texts)) {
    expect(text.trim(), key).not.toBe("");
    // a placeholder of the English text is kept
    const english = ({ ...TEXTS, "error.not-found": '"{project}"' } as Record<string, string>)[key];
    for (const name of english?.match(/\{\w+\}/g) ?? []) expect(text, key).toContain(name);
  }
});
