// The views that came while the application was in use (new-views.ts).

import { beforeEach, expect, it } from "vitest";
import { NewViews } from "../../src/shell/new-views.js";

const opened = (commands: string[]) => {
  const views = new NewViews();
  views.start(commands, "alice/a");
  return views;
};
beforeEach(() => localStorage.clear());

it("what came with an install is new until it is opened, also on a page loaded since", () => {
  const views = opened(["x/a"]);
  expect([views.has("x/a"), views.arrived()]).toEqual([false, []]);
  views.update(["x/a", "x/b", "x/c"]);
  expect([views.arrived(), views.has("x/b")]).toEqual([["x/b", "x/c"], true]);
  views.told(["x/b", "x/c"]);
  expect(views.arrived()).toEqual([]);
  views.seen(["x/b", undefined]);
  const again = opened(["x/a", "x/b", "x/c", "x/d"]);
  expect(["x/b", "x/c", "x/d"].map(again.has)).toEqual([false, true, true]);
  // it is there as the page comes: no news to tell
  expect(again.arrived()).toEqual([]);
  // removed and installed anew
  again.update(["x/a", "x/c"]);
  again.update(["x/a", "x/b", "x/c"]);
  expect(again.arrived()).toEqual(["x/b"]);
});
