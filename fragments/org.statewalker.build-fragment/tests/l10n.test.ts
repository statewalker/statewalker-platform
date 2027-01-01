// The sidecar org.statewalker.build-fragment.l10n is complete (statewalker/statewalker-root#1102):
// the builder's title (the Problems view and the notifications show it) and its menu items in French, German and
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
  expect(Object.keys(texts).sort()).toEqual([
    "builder.title",
    "help.fragment-parts.keywords",
    "help.fragment-parts.text",
    "help.fragment-parts.title",
    "help.fragment.keywords",
    "help.fragment.text",
    "help.fragment.title",
    "help.groups.features",
    "menus.file.org.statewalker.build-fragment/new",
    "menus.run.org.statewalker.build-fragment/release",
    "menus.run.org.statewalker.build-fragment/run-here",
    "run.reason",
    "template.feature.description",
    "template.feature.title",
    "template.fragment.description",
    "template.fragment.title",
  ]);
  for (const [key, text] of Object.entries(texts)) expect(text.trim(), key).not.toBe("");
});
