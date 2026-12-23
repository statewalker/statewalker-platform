// Where a view type's `place` puts its views (statewalker/statewalker-root#1059): the first wish
// that can be met with the panels open, mirrored under right-to-left.

import { expect, it } from "vitest";
import { pageSurfaces } from "../../src/shell/surfaces.js";
import { meetPlace } from "../../src/shell/view-place.js";

const open = [
  { id: "list:b", type: "org.example/list", floating: false },
  { id: "list:a", type: "org.example/list", floating: false },
  { id: "tools", type: "org.example/tools", floating: true },
  { id: "unknown", type: undefined, floating: false },
];

it("takes the first wish that can be met", () => {
  const places = [
    { beside: "org.example/closed", side: "end" as const },
    { zone: "aside" as const, width: 300 },
    { zone: "main" as const },
  ];
  expect(meetPlace(places, open)).toEqual({ kind: "zone", zone: "aside", width: 300 });
  expect(meetPlace(places.slice(0, 1), open)).toBeUndefined();
  expect(meetPlace([], open)).toBeUndefined();
});

it("opens beside the view of the type last in front, on the side named", () => {
  const at = (side: "start" | "end" | "above" | "below" | "tab", dir?: "rtl") =>
    meetPlace([{ beside: "org.example/list", side, width: 200 }], open, dir);
  expect(at("end")).toEqual({
    kind: "beside",
    referencePanel: "list:b",
    direction: "right",
    width: 200,
  });
  expect(at("start")).toMatchObject({ direction: "left" });
  expect(at("above")).toMatchObject({ direction: "above" });
  expect(at("below")).toMatchObject({ direction: "below" });
  expect(at("tab")).toMatchObject({ direction: "within" });
  expect(at("end", "rtl")).toMatchObject({ direction: "left" });
  expect(at("start", "rtl")).toMatchObject({ direction: "right" });
});

it("joins a floating view as a tab, never splits its window", () => {
  const tools = "org.example/tools";
  expect(meetPlace([{ beside: tools, side: "tab" }], open)).toMatchObject({
    referencePanel: "tools",
    direction: "within",
  });
  expect(meetPlace([{ beside: tools, side: "end" }], open)).toBeUndefined();
});

it("floats in the corner named, the top end by default, mirrored under right-to-left", () => {
  expect(meetPlace([{ zone: "floating" }], open)).toEqual({
    kind: "floating",
    width: 360,
    height: 320,
    position: { top: 24, right: 24 },
  });
  const corner = { zone: "floating" as const, corner: "bottom-start" as const, width: 200 };
  expect(meetPlace([corner], open)).toMatchObject({
    width: 200,
    position: { bottom: 24, left: 24 },
  });
  expect(meetPlace([corner], open, "rtl")).toMatchObject({ position: { bottom: 24, right: 24 } });
});

it("reads a surface's type and places from its model, and the zone the layout gave it", () => {
  const place = [{ zone: "aside" }];
  const model = { surface: { type: "org.example/list", place } };
  expect(pageSurfaces.type(model)).toBe("org.example/list");
  expect(pageSurfaces.places(model)).toEqual(place);
  expect(pageSurfaces.type(undefined)).toBeUndefined();
  expect(pageSurfaces.places({ surface: { type: "x" } })).toEqual([]);
  expect(pageSurfaces.layoutZone("view-place-test")).toBeUndefined();
  pageSurfaces.place("view-place-test", "side");
  expect(pageSurfaces.layoutZone("view-place-test")).toBe("side");
});
