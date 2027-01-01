// The arrangement of a place, kept as another one comes (leaving.ts).

import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { appPlaces } from "../../src/shell/app-places.js";
import { useLeaving } from "../../src/shell/leaving.js";

afterEach(() => {
  cleanup();
  appPlaces.start();
});

it("keeps it also in the places that an install brings to an application without any", () => {
  const left = { sizes: {}, fronts: [], folded: [] } as never;
  appPlaces.start({}, "alice/leaving");
  renderHook(() => useLeaving(() => left, "desktop"));
  const places = ["files", "notes"].map((id) => ({
    id,
    title: id,
    icon: "folder",
    views: [`x/${id}`],
  }));
  appPlaces.update({ places });
  expect(appPlaces.left("desktop")).toBeUndefined();
  appPlaces.enter("notes");
  appPlaces.enter("files");
  expect(appPlaces.left("desktop")).toEqual(left);
});
