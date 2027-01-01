// The fragment's contract as a package: its ids, its Workflow and steps (running jobs store their
// names), its commands' declarations, and its texts in every language.

import { contractProblems } from "@statewalker/core.sdk";
import { NoModel } from "@statewalker/system.agents/api";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import de from "../src/l10n/de.json" with { type: "json" };
import fr from "../src/l10n/fr.json" with { type: "json" };
import ru from "../src/l10n/ru.json" with { type: "json" };
import { TEXTS } from "../src/texts.js";
import { sites } from "./app.js";

test("the fragment is org.statewalker.sites, written by its Workflow's steps", () => {
  expect(sites.id).toBe(api.ID);
  expect(sites.bindings?.workflows?.map((w) => w.name)).toEqual(["write"]);
  expect(Object.keys(sites.steps ?? {}).sort()).toEqual(["begin", "finish", "work"]);
  expect(contractProblems(api)).toEqual([]);
});

test("without a model it fails as every fragment does", () => {
  const same = JSON.parse(JSON.stringify(NoModel));
  for (const { errors } of [api.NewSite, api.WriteSite, api.RewritePage])
    expect(JSON.parse(JSON.stringify(errors?.["no-model"]))).toEqual(same);
});

test.each(Object.entries({ de, fr, ru }))(
  "%s has every text",
  (_, texts: Record<string, string>) => {
    expect(Object.keys(texts).sort()).toEqual(Object.keys(fr).sort());
    for (const [key, english] of Object.entries(TEXTS))
      for (const name of english.match(/\{\w+\}/g) ?? [""]) expect(texts[key], key).toContain(name);
  },
);
