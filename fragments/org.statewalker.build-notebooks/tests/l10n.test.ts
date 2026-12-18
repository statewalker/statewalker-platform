// The sidecar org.statewalker.build-notebooks.l10n is complete (statewalker/statewalker-root#859):
// the builder's title (the Problems view and the notifications show it) in French, German and
// Russian. Read from its files: the sidecar depends on this fragment, not the other way round.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const SIDECAR = join(
  import.meta.dirname,
  "..",
  "..",
  "org.statewalker.build-notebooks.l10n",
  "src",
);

test.each(["fr", "de", "ru"])("%s has every key, and only those", (locale) => {
  const texts = JSON.parse(readFileSync(join(SIDECAR, `${locale}.json`), "utf8")) as Record<
    string,
    string
  >;
  expect(Object.keys(texts).sort()).toEqual(["builder.title"]);
  for (const [key, text] of Object.entries(texts)) expect(text.trim(), key).not.toBe("");
});
