// The client half names its view's tab (statewalker-platform#342): the page's tab reads the
// view's title, with an icon, not the surface's id.
import type { ClientRenderer, SurfaceInfo } from "@statewalker/core.kernel/client";
import { expect, it } from "vitest";
import { activate } from "../src/client.js";

it("describes its view's surface: title from the view's data model, and an icon", () => {
  const surfaces: SurfaceInfo[] = [];
  activate({ define() {}, surface: (info) => surfaces.push(info) } as ClientRenderer);
  expect(surfaces).toHaveLength(1);
  const [info] = surfaces as [SurfaceInfo];
  const matches = (id: string) =>
    typeof info.match === "string" ? info.match === id : info.match(id);
  expect(matches("hello")).toBe(true);
  expect(matches("hello-2")).toBe(false);
  expect(info.icon).toBe("info");
  const title = info.title as (id: string, model: unknown, t: never) => string;
  expect(title("hello", { title: "Translated" }, undefined as never)).toBe("Translated");
  expect(title("hello", undefined, undefined as never)).toBe("Hello");
});
