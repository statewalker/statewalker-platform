// The sidecar org.statewalker.preview.l10n is complete (statewalker/statewalker-root#859): every
// text of the client half, the tab's title and the menu, in French, German and Russian. Read from
// its files: the sidecar depends on this fragment, not the other way round.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { STEP_TEXTS } from "../src/steps.js";
import { TEXTS } from "../src/texts.js";

const SIDECAR = join(import.meta.dirname, "..", "src", "l10n");
const KEYS = [
  ...Object.keys({ ...TEXTS, ...STEP_TEXTS }),
  "views.preview",
  "menus.view.org.statewalker.preview/show",
  "menus.run.org.statewalker.preview/show",
].sort();

test.each(["fr", "de", "ru"])("%s has every key, and only those", (locale) => {
  const texts = JSON.parse(readFileSync(join(SIDECAR, `${locale}.json`), "utf8")) as Record<
    string,
    string
  >;
  expect(Object.keys(texts).sort()).toEqual(KEYS);
  for (const [key, text] of Object.entries(texts)) expect(text.trim(), key).not.toBe("");
});
