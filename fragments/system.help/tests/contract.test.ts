// The fragment's contract as a package, and its sidecar.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { contractProblems } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";

test("the fragment is system.help; its commands are whole", () => {
  expect(fragment.id).toBe(api.ID);
  expect(contractProblems(api)).toEqual([]);
});

test.each(["fr", "de", "ru"])("%s has every key of the window, and only those", (locale) => {
  const src = join(import.meta.dirname, "..", "src");
  const asked = readdirSync(src)
    .filter((f) => f.endsWith(".ts"))
    .flatMap((f) => [...readFileSync(join(src, f), "utf8").matchAll(/\bt\(\s*"([^"]+)"/g)])
    .map((m) => m[1] as string);
  const texts = JSON.parse(readFileSync(join(src, "l10n", `${locale}.json`), "utf8")) as object;
  // the pages' own keys are checked for every fragment (the repository's tests/help.test.ts)
  expect(
    Object.keys(texts)
      .filter((k) => !k.startsWith("help."))
      .sort(),
  ).toEqual(
    [
      ...new Set(asked),
      "error.no-topic",
      "menus.help.system.help/show",
      "menus.help.system.help/show-view",
      "views.view",
    ].sort(),
  );
});
