// Where the dock places a new panel (statewalker-platform#356): beside the editors by its zone, or
// in a group of the main area its client half names, so a fragment's many panels (the debugger's
// ten) open in an arrangement instead of one overflowing tab strip.

import { expect, it } from "vitest";
import { edgeOf, placeOf } from "../../src/shell/layouts.js";

const panels = [
  { id: "explorer", zone: "side" as const },
  { id: "editor:a", zone: "main" as const },
];

it("places a main view within the editors, a side one left of them, an aside right", () => {
  expect(placeOf("editor:b", "main", undefined, panels, "explorer")).toEqual({
    referencePanel: "editor:a",
    direction: "within",
  });
  expect(placeOf("outline", "aside", undefined, panels, "explorer")).toEqual({
    referencePanel: "editor:a",
    direction: "right",
  });
  expect(placeOf("editor:a", "main", undefined, [panels[0] as never], "explorer")).toEqual({
    referencePanel: "explorer",
    direction: "right",
  });
});

it("opens a group's first view split from the editors or another group, the rest within it", () => {
  const run = { id: "run", direction: "right" as const };
  const time = { id: "time", from: "run", direction: "below" as const };
  expect(placeOf("control", "main", run, panels, "explorer")).toEqual({
    referencePanel: "editor:a",
    direction: "right",
  });
  const withRun = [...panels, { id: "control", zone: "main" as const, group: "run" }];
  // a view of another group of the main area is no editor: the editors stay the reference
  expect(placeOf("editor:b", "main", undefined, withRun, "explorer")).toEqual({
    referencePanel: "editor:a",
    direction: "within",
  });
  expect(placeOf("breakpoints", "main", run, withRun, "explorer")).toEqual({
    referencePanel: "control",
    direction: "within",
  });
  expect(placeOf("timeline", "main", time, withRun, "explorer")).toEqual({
    referencePanel: "control",
    direction: "below",
  });
  // the group it splits from not open: from the editors
  expect(placeOf("timeline", "main", time, panels, "explorer")).toEqual({
    referencePanel: "editor:a",
    direction: "below",
  });
});

// Right-to-left (statewalker/statewalker-root#913, ADR rtl-and-white-labelling decision 2): the
// zones are logical, so `side` opens at the editors' start, the right under `dir="rtl"`, and
// `aside` at their end, the left; a group's `"end"` is the right or the left the same way.
it("mirrors the zones under right-to-left: side right of the editors, aside left", () => {
  const home = [{ id: "editor:a", zone: "main" as const }];
  expect(placeOf("explorer", "side", undefined, home, "explorer", "rtl")).toEqual({
    referencePanel: "editor:a",
    direction: "right",
  });
  expect(placeOf("explorer", "side", undefined, home, "explorer", "ltr")).toEqual({
    referencePanel: "editor:a",
    direction: "left",
  });
  expect(placeOf("outline", "aside", undefined, panels, "explorer", "rtl")).toEqual({
    referencePanel: "editor:a",
    direction: "left",
  });
  // a second side view is a tab of the last one, in either direction
  expect(placeOf("outline", "side", undefined, panels, "explorer", "rtl")).toEqual({
    referencePanel: "explorer",
    direction: "within",
  });
  // a main view with no editor open: at home's end
  expect(placeOf("editor:a", "main", undefined, [panels[0] as never], "explorer", "rtl")).toEqual({
    referencePanel: "explorer",
    direction: "left",
  });
});

it("keeps the views of a side in one place, one at a time, and those below under the editors", () => {
  const one = [...panels, { id: "outline", zone: "aside" as const }];
  expect(placeOf("props", "aside", undefined, one, "explorer")).toEqual({
    referencePanel: "outline",
    direction: "within",
  });
  expect(placeOf("problems", "below", undefined, one, "explorer")).toEqual({
    referencePanel: "editor:a",
    direction: "below",
  });
  const two = [...one, { id: "problems", zone: "below" as const }];
  expect(placeOf("tests", "below", undefined, two, "explorer")).toEqual({
    referencePanel: "problems",
    direction: "within",
  });
  expect(edgeOf("below", [])).toEqual({ direction: "below" });
});

it("splits a group at the end, the left under right-to-left; below stays below", () => {
  const run = { id: "run", direction: "end" as const };
  const time = { id: "time", from: "run", direction: "below" as const };
  expect(placeOf("control", "main", run, panels, "explorer")).toEqual({
    referencePanel: "editor:a",
    direction: "right",
  });
  expect(placeOf("control", "main", run, panels, "explorer", "rtl")).toEqual({
    referencePanel: "editor:a",
    direction: "left",
  });
  expect(placeOf("timeline", "main", time, panels, "explorer", "rtl")).toEqual({
    referencePanel: "editor:a",
    direction: "below",
  });
});

it('reads the old "right" as "end" (for one release)', () => {
  const old = { id: "run", direction: "right" as const };
  expect(placeOf("control", "main", old, panels, "explorer", "ltr")?.direction).toBe("right");
  expect(placeOf("control", "main", old, panels, "explorer", "rtl")?.direction).toBe("left");
});

it("with no view to go by, a panel takes its zone's side of the dock, never the group in front", () => {
  const side = { id: "nav", zone: "side" as const };
  const aside = { id: "outline", zone: "aside" as const };
  const grouped = { id: "control", zone: "main" as const, group: "run" };
  // what placeOf leaves open: no editor and no home docked
  expect(placeOf("note", "main", undefined, [aside], undefined)).toBeUndefined();
  expect(placeOf("props", "aside", undefined, [side], undefined)).toBeUndefined();
  expect(edgeOf("main", [aside])).toEqual({ direction: "left" });
  expect(edgeOf("main", [side])).toEqual({ direction: "right" });
  expect(edgeOf("main", [])).toEqual({ direction: "right" });
  expect(edgeOf("aside", [side])).toEqual({ direction: "right" });
  expect(edgeOf("side", [aside])).toEqual({ direction: "left" });
  // the views of its zone are there
  expect(edgeOf("aside", [side, aside])).toEqual({
    referencePanel: "outline",
    direction: "within",
  });
  expect(edgeOf("main", [aside, grouped])).toEqual({
    referencePanel: "control",
    direction: "within",
  });
  // mirrored under right-to-left
  expect(edgeOf("main", [aside], "rtl")).toEqual({ direction: "right" });
  expect(edgeOf("side", [aside], "rtl")).toEqual({ direction: "right" });
});
