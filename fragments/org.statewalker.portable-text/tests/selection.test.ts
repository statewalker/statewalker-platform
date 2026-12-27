// The cursor kept by index and found again in the same document read anew, whose keys are others.

import { expect, test } from "vitest";
import { keptSelection, selectionOf } from "../client/selection.js";

const value = (k: string, text = "world") => [
  { _key: `${k}1`, children: [{ _key: `${k}2`, text: "a" }] },
  {
    _key: `${k}3`,
    children: [
      { _key: `${k}4`, text: "hello " },
      { _key: `${k}5`, text },
    ],
  },
];
const point = (block: string, child: string, offset: number) => ({
  path: [{ _key: block }, "children", { _key: child }],
  offset,
});

test("a selection is found again under other keys", () => {
  const kept = keptSelection(
    { anchor: point("a1", "a2", 1), focus: point("a3", "a5", 4) },
    value("a"),
  );
  expect(JSON.parse(JSON.stringify(kept))).toEqual(kept);
  expect(selectionOf(kept, value("b"))).toEqual({
    anchor: point("b1", "b2", 1),
    focus: point("b3", "b5", 4),
  });
  // a shorter text: at its end
  expect(selectionOf(kept, value("b", "w"))?.focus.offset).toBe(1);
});

test("what is not there any more, or is no selection, selects nothing", () => {
  const kept = keptSelection(
    { anchor: point("a3", "a5", 0), focus: point("a3", "a5", 0) },
    value("a"),
  );
  expect(selectionOf(kept, value("b").slice(0, 1))).toBeNull();
  expect(keptSelection(null, value("a"))).toBeUndefined();
  for (const broken of [undefined, null, 3, {}, { anchor: { path: ["x"] }, focus: 1 }])
    expect(selectionOf(broken, value("a"))).toBeNull();
});
