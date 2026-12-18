// Where the dock places a new panel (statewalker-platform#356): beside the editors by its zone, or
// in a group of the main area its client half names, so a fragment's many panels (the debugger's
// ten) open in an arrangement instead of one overflowing tab strip.

import { expect, it } from "vitest";
import { placeOf } from "../src/layouts.js";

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
