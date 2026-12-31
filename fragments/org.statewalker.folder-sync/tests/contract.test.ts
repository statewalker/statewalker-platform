// The fragment's contract as a package: its id, its commands' declarations and who gets them, its
// two halves, and its texts in every language.

import { fragmentPackage } from "@statewalker/core.host.node/testing";
import { contractProblems } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import runtimeHalf from "../src/index.js";
import de from "../src/l10n/de.json" with { type: "json" };
import fr from "../src/l10n/fr.json" with { type: "json" };
import ru from "../src/l10n/ru.json" with { type: "json" };
import { TEXTS } from "../src/texts.js";

const fragment = await fragmentPackage(new URL("..", import.meta.url));

test("the fragment is its api's ID, and its commands are declared whole", () => {
  expect(fragment.id).toBe(api.ID);
  expect(contractProblems(api)).toEqual([]);
  const exposed = Object.values(api)
    .filter((v) => typeof v === "object" && "expose" in v && !!v.expose)
    .map((v) => (v as { id: string }).id.split("/")[1]);
  expect(exposed.sort()).toEqual(["list", "pair", "resolve", "sync", "unpair"]);
});

test("the runtime half stands alone; the package pairs it with its server part", () => {
  expect(runtimeHalf.server).toBeUndefined();
  expect(Object.keys(fragment.server ?? {}).sort()).toEqual([
    "add",
    "alarm",
    "list",
    "looked",
    "remove",
    "rpc",
    "wake",
  ]);
});

test.each(Object.entries({ de, fr, ru }))(
  "%s has every text",
  (_, texts: Record<string, string>) => {
    expect(Object.keys(texts).sort()).toEqual(Object.keys(fr).sort());
    for (const [key, english] of Object.entries(TEXTS))
      for (const name of english.match(/\{\w+\}/g) ?? [""]) expect(texts[key], key).toContain(name);
  },
);
