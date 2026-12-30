// Every text of the comparisons, and every declared error of the folders', in German, French and
// Russian.

import { expect, test } from "vitest";
import de from "../src/l10n/de.json" with { type: "json" };
import fr from "../src/l10n/fr.json" with { type: "json" };
import ru from "../src/l10n/ru.json" with { type: "json" };
import { FOLDER_LABELS, LABELS, TEXTS } from "../src/labels.js";

const KEYS = [
  ...Object.keys({ ...LABELS, ...FOLDER_LABELS, ...TEXTS }),
  "views.comparison",
  "views.folders",
  "error.not-a-folder",
  "error.too-many",
].sort();

test.each(Object.entries({ de, fr, ru }))("%s has every key, and only those", (_, texts) => {
  expect(Object.keys(texts).sort()).toEqual(KEYS);
});
