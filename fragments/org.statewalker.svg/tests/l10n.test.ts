// The sidecar is complete: every text of the editor and of its help, in German, French and Russian.

import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { LABELS } from "../src/labels.js";

const KEYS = [
  ...Object.keys(LABELS).map((key) => `drawing.${key}`),
  ...["conflict", "keepMine", "name", "saved", "takeTheirs"].map((key) => `editor.${key}`),
  ...["keywords", "text", "title"].map((key) => `help.drawing.${key}`),
].sort();

test.each(["de", "fr", "ru"])("%s has every key, and only those", (locale) => {
  const file = new URL(`../src/l10n/${locale}.json`, import.meta.url);
  const texts = JSON.parse(readFileSync(file, "utf8")) as Record<string, string>;
  expect(Object.keys(texts).sort()).toEqual(KEYS);
  for (const [key, text] of Object.entries(texts)) expect(text.trim(), key).not.toBe("");
});
