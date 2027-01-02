// The sidecar is complete: every text of the fragment and of its help, in German, French and Russian.

import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { LABELS } from "../src/views.js";

const KEYS = [
  ...["kinds.door", "kinds.wall", "action.show", "model.empty", "model.failed"],
  ...["action.new", "error.no-place", "new.name", "menus.file.org.statewalker.floor-plan/new"],
  ...["left", "doors", "shapes", ...Object.keys(LABELS)].map((key) => `model.${key}`),
  ...["keywords", "text", "title"].map((key) => `help.plan.${key}`),
].sort();

test.each(["de", "fr", "ru"])("%s has every key, and only those", (locale) => {
  const file = new URL(`../src/l10n/${locale}.json`, import.meta.url);
  const texts = JSON.parse(readFileSync(file, "utf8")) as Record<string, string>;
  expect(Object.keys(texts).sort()).toEqual(KEYS);
  for (const [key, text] of Object.entries(texts)) expect(text.trim(), key).not.toBe("");
});
