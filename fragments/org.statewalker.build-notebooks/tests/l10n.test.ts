// The sidecar org.statewalker.build-notebooks.l10n is complete (statewalker/statewalker-root#859):
// the builder's title (the Problems view and the notifications show it) and its templates' in French, German and
// Russian. Read from its files: the sidecar depends on this fragment, not the other way round.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const SIDECAR = join(import.meta.dirname, "..", "src", "l10n");

test.each(["fr", "de", "ru"])("%s has every key, and only those", (locale) => {
  const texts = JSON.parse(readFileSync(join(SIDECAR, `${locale}.json`), "utf8")) as Record<
    string,
    string
  >;
  // the help pages are checked with every fragment's (the repository's tests/help.test.ts)
  const own = Object.keys(texts).filter((key) => !key.startsWith("help."));
  expect(own.sort()).toEqual([
    "builder.title",
    "template.dashboard.description",
    "template.dashboard.title",
    "template.report.description",
    "template.report.title",
  ]);
  for (const [key, text] of Object.entries(texts)) expect(text.trim(), key).not.toBe("");
});
