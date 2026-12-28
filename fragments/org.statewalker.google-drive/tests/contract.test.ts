// The fragment's contract as a package: its id, its plain api, its contribution, and a text of its
// sidecar for everything its form and its answers say.

import { contractProblems, declaredContributions } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";
import de from "../src/l10n/de.json" with { type: "json" };
import fr from "../src/l10n/fr.json" with { type: "json" };
import ru from "../src/l10n/ru.json" with { type: "json" };
import { storageType } from "../src/storage-type.js";

test("the fragment is org.statewalker.google-drive, its api's ID", () => {
  expect(api.ID).toBe("org.statewalker.google-drive");
  expect(fragment.id).toBe(api.ID);
  expect(contractProblems(api)).toEqual([]);
});

test("it provides one kind of storage", () => {
  expect(declaredContributions(fragment)).toHaveLength(1);
});

test.each(Object.entries({ de, fr, ru }))("%s has every text of its form", (_, texts) => {
  const key = `storages.${storageType.id}`;
  const wanted = [`${key}.title`, `${key}.help`];
  for (const { name, ...parameter } of storageType.parameters)
    for (const part of ["label", "placeholder", "help"] as const)
      if (parameter[part]) wanted.push(`${key}.${name}.${part}`);
  expect(
    Object.keys(texts)
      .filter((k) => k.startsWith("storages."))
      .sort(),
  ).toEqual(wanted.sort());
});
