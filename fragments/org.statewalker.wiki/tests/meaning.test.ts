// The wiki's search with a model (statewalker/statewalker-root#1088): what the words and the meaning
// find in several wikis is one order, whether or not a wiki has anything found by its meaning.

import { Status } from "@statewalker/fragment.search/api";
import { WriteFile } from "@statewalker/system.files/api";
import { expect, test, vi } from "vitest";
import { SearchWiki } from "../src/api.js";
import { type Json, start } from "./app.js";

// the small model of the search fragment's tests; by its address, so this package's build, which
// writes the types of what its files import, doesn't write there
const MODEL = new URL("../../org.statewalker.search/tests/model.ts", import.meta.url).href;

const DOCS = {
  "garage/fleet.md": "# Car repair\nHow to repair a car: the car repair manual for the automobile.",
  "garage/other.md": "# Oil\nOil is black.",
  "minutes/m1.md": "# Meeting\nWe should repair the printer.",
  "minutes/m2.md": "# Lunch\nPizza was served to everyone at noon.",
};

test("the best section comes first, whichever wiki it is in", async () => {
  const { shipModel } = (await import(/* @vite-ignore */ MODEL)) as {
    shipModel(): Promise<string>;
  };
  const a = await start(await shipModel());
  try {
    const ok = a.as(a.alice);
    for (const [path, text] of Object.entries(DOCS))
      await ok(WriteFile, { uri: `resource://notes/${path}`, text });
    const find = async (limit: number) =>
      (await ok(SearchWiki, { query: "car repair", limit })).results.map((r: Json) => r.path);
    await find(5);
    await vi.waitFor(async () => {
      const { documents, meaning } = (await ok(Status, {})).indexes[0];
      expect([documents, meaning]).toEqual([4, 4]);
    }, 10_000);
    expect(await find(5)).toEqual(["fleet.md", "m1.md"]);
    expect(await find(1)).toEqual(["fleet.md"]);
  } finally {
    await a.h.close();
  }
}, 60_000);
