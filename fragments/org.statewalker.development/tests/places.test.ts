// What the application is made of: its places name views of the fragments it asks for.

import { type ApplicationPlace, placeCommands } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import pkg from "../package.json" with { type: "json" };
import fragment from "../src/index.js";

const { title, places = [] } = fragment.application ?? {};
const commands = (place?: ApplicationPlace) => place?.views.flatMap(placeCommands) ?? [];

test("it is a perspective of its own name, whose first place opens the files", () => {
  expect(title).toMatchObject({ en: "Development" });
  expect(commands(places[0])[0]).toBe("system.explorer/show-explorer");
  expect(places.every((place) => place.views.length)).toBe(true);
});

test("it asks for the fragments of the first view of each place", () => {
  const needs = Object.keys(pkg.statewalker.requires);
  for (const place of places) {
    const [first] = commands(place);
    if (first) expect(needs).toContain(first.split("/")[0]);
  }
});
