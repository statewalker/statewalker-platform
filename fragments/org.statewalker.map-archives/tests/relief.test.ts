// @vitest-environment jsdom
// The heights in the style that MapLibre draws: where their shadows lie, and what its ground is made of.

import type { StyleSpecification } from "maplibre-gl";
import { expect, test, vi } from "vitest";
import type { Relief } from "../src/api.js";

// it asks for workers and WebGL as it is loaded
vi.mock("maplibre-gl", () => ({ addProtocol() {}, Map: class {}, setWorkerUrl() {} }));
const { withRelief } = await import("../client/map.js");

const base: StyleSpecification = {
  version: 8,
  sources: { base: { type: "vector" } },
  layers: [
    { id: "earth", type: "fill", source: "base", "source-layer": "earth" },
    { id: "water", type: "fill", source: "base", "source-layer": "water" },
    { id: "roads", type: "line", source: "base", "source-layer": "roads" },
  ],
};
const relief = (rev: string): Relief => ({ rev, box: [6, 45, 8, 47], deepest: 12, credits: "" });

test("shadows lie on the land, and under water and roads", () => {
  const style = withRelief(base, relief("a"), "light", "shaded");
  expect(style.layers.map(({ id }) => id)).toEqual(["earth", "relief", "water", "roads"]);
  expect(style.terrain).toBeUndefined();
  expect(base.layers).toHaveLength(3);
});

test("other heights are another ground: MapLibre would go on with the old ones else", () => {
  const [one, two] = ["a", "b"].map((rev) => withRelief(base, relief(rev), "light", "ground"));
  const sourceOf = (style?: StyleSpecification) => style?.sources[style.terrain?.source ?? ""];
  expect(one?.terrain?.source).not.toBe(two?.terrain?.source);
  expect(sourceOf(two)).toMatchObject({ tiles: [expect.stringContaining("/b/")], maxzoom: 12 });
});
