// The sidecar org.statewalker.doc-versions.l10n is complete (statewalker/statewalker-root#863):
// every text of the client half, the settings, the view's tab and every declared error,
// in French, German and Russian. Read
// from its files: the sidecar depends on this fragment, not the other way round.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import { FILES, TEXTS } from "../src/texts.js";

const SIDECAR = join(import.meta.dirname, "..", "src", "l10n");
const KEYS = [
  ...Object.keys(TEXTS),
  ...Object.keys(FILES),
  "settingsGroups.doc-versions.title",
  "settings.auto.title",
  "settings.auto.description",
  "settings.keep.title",
  "settings.keep.description",
  ...["10", "50", "100", "500", "all"].map((v) => `settings.keep.choices.${v}`),
  "views.versions",
  ...new Set(
    Object.values(api).flatMap((t) =>
      typeof t === "object" && t?.kind === "command"
        ? Object.keys((t as { errors?: object }).errors ?? {}).map((code) => `error.${code}`)
        : [],
    ),
  ),
].sort();

test.each(["fr", "de", "ru"])("%s has every key, and only those", (locale) => {
  const texts = JSON.parse(readFileSync(join(SIDECAR, `${locale}.json`), "utf8")) as Record<
    string,
    string
  >;
  // the help pages are checked with every fragment's (the repository's tests/help.test.ts)
  const own = Object.keys(texts).filter((key) => !key.startsWith("help."));
  expect(own.sort()).toEqual(KEYS);
  for (const [key, text] of Object.entries(texts)) expect(text.trim(), key).not.toBe("");
});
