// The sidecar org.statewalker.developer.l10n is complete: every text of the fragment, in French,
// German and Russian, with the English text's places kept. The English is in the sources, beside
// each key.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const SRC = join(import.meta.dirname, "..", "src");
const source = readdirSync(SRC)
  .filter((name) => name.endsWith(".ts"))
  .map((name) => readFileSync(join(SRC, name), "utf8"))
  .join("\n");
const TEXTS: Record<string, string> = {
  ...Object.fromEntries(
    [...source.matchAll(/\bt\(\s*"([^"]+)",\s*"([^"]+)"/g)].map(([, key, text]) => [key, text]),
  ),
  "error.not-found": "{project}",
  "help.sentence.title": "",
  "help.sentence.text": "",
  "help.sentence.keywords": "",
  "error.no-agent": "{why}",
  "error.no-storage": "",
  "error.no-template": "{template} {templates}",
  "error.not-a-name": "{name}",
  "menus.file.org.statewalker.developer/start": "",
  "views.start-page": "",
  "menus.run.org.statewalker.developer/fix": "",
};

test.each(["fr", "de", "ru"])("%s has every key, and only those", (locale) => {
  const texts = JSON.parse(readFileSync(join(SRC, "l10n", `${locale}.json`), "utf8")) as Record<
    string,
    string
  >;
  expect(Object.keys(texts).sort()).toEqual(Object.keys(TEXTS).sort());
  for (const [key, text] of Object.entries(texts)) {
    expect(text.trim(), key).not.toBe("");
    for (const name of TEXTS[key]?.match(/\{\w+\}/g) ?? []) expect(text, key).toContain(name);
  }
});
