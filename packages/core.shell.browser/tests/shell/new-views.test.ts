// The views that came while the application was in use (new-views.ts).

import { beforeEach, expect, it } from "vitest";
import { NewViews } from "../../src/shell/new-views.js";

/** The fragments of the commands. */
const of = (commands: string[]) => [...new Set(commands.map((c) => c.split("/")[0] as string))];
const opened = (commands: string[], fragments = of(commands)) => {
  const views = new NewViews();
  views.start(commands, fragments, "alice/a");
  return views;
};
beforeEach(() => localStorage.clear());

it("what came with an install is new until it is opened, also on a page loaded since", () => {
  const views = opened(["a/show"]);
  expect([views.has("a/show"), views.arrived()]).toEqual([false, []]);
  views.update(["a/show", "b/show", "c/show"], of(["a/show", "b/show", "c/show"]));
  expect([views.arrived(), views.has("b/show")]).toEqual([["b/show", "c/show"], true]);
  views.told(["b/show", "c/show"]);
  expect(views.arrived()).toEqual([]);
  views.seen(["b/show", undefined]);
  const again = opened(["a/show", "b/show", "c/show", "d/show"]);
  expect(["b/show", "c/show", "d/show"].map(again.has)).toEqual([false, true, true]);
  // it is there as the page comes: no news to tell
  expect(again.arrived()).toEqual([]);
  // removed and installed anew
  again.update(["a/show", "c/show"], of(["a/show", "c/show"]));
  again.update(["a/show", "b/show", "c/show"], of(["a/show", "b/show", "c/show"]));
  expect(again.arrived()).toEqual(["b/show"]);
});

it("a view that was there is not new when an installed application comes and names it", () => {
  const views = opened([], ["a", "b"]);
  views.update(["a/show", "b/show", "c/show"], ["a", "b", "c", "household"]);
  expect(views.arrived()).toEqual(["c/show"]);
  expect(["a/show", "b/show", "c/show"].map(views.has)).toEqual([false, false, true]);
});
