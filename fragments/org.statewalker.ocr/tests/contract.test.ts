// The fragment's contract as a package: its id is its api's ID; its runtime half stands alone; its
// texts are in German, French and Russian.

import { declaredContributions } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";
import de from "../src/l10n/de.json" with { type: "json" };
import fr from "../src/l10n/fr.json" with { type: "json" };
import ru from "../src/l10n/ru.json" with { type: "json" };

test("the fragment is org.statewalker.ocr, its api's ID, and its runtime half stands alone", () => {
  expect(api.ID).toBe("org.statewalker.ocr");
  expect(fragment.id).toBe(api.ID);
  expect(fragment.version).toBeUndefined();
  expect(fragment.server).toBeUndefined();
  expect(declaredContributions(fragment)?.length).toBeGreaterThan(0);
});

test.each(Object.entries({ de, fr, ru }))("%s has every text", (_, texts) => {
  expect(Object.keys(texts).sort()).toEqual([
    "help.recognition.keywords",
    "help.recognition.text",
    "help.recognition.title",
    "job.title",
    "settings.recognize.description",
    "settings.recognize.title",
  ]);
  for (const text of Object.values(texts)) expect(text.trim()).not.toBe("");
});
