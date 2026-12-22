// A tab's title and icon (statewalker/statewalker-root#1007): what a fragment's client half says
// of the surface, else what the hub sent with it from its view type (`/surface` in its data
// model: the title translated, the icon), else nothing (the page falls back to the surface's id
// or its file's type).

import { expect, it } from "vitest";
import { pageSurfaces } from "../../src/shell/surfaces.js";

const t = (_key: string, english: string) => english;

it("names a tab by its view type when no client half describes the surface", () => {
  const model = { surface: { title: "Hallo", icon: "info" }, title: "Hallo" };
  expect(pageSurfaces.title("org.example.a2ui-only", model, t)).toBe("Hallo");
  expect(pageSurfaces.icon("org.example.a2ui-only", model)).toBe("info");
});

it("has nothing to say of a surface neither describes: no title, no icon", () => {
  expect(pageSurfaces.title("plain", { title: "A view's own data" }, t)).toBeUndefined();
  expect(pageSurfaces.icon("plain", { title: "A view's own data" })).toBeUndefined();
  expect(pageSurfaces.title("plain", undefined, t)).toBeUndefined();
  expect(pageSurfaces.icon("plain", { surface: "not an object" })).toBeUndefined();
});

it("prefers what a client half says over the view type's", () => {
  pageSurfaces.add({ match: "described", title: ["described.title", "Described"], icon: "star" });
  const model = { surface: { title: "From the type", icon: "info" } };
  expect(pageSurfaces.title("described", model, t)).toBe("Described");
  expect(pageSurfaces.icon("described", model)).toBe("star");
  // a client half that only places its surface still gets the type's title and icon
  pageSurfaces.add({ match: "placed", zone: "side" });
  expect(pageSurfaces.title("placed", model, t)).toBe("From the type");
  expect(pageSurfaces.icon("placed", model)).toBe("info");
});
