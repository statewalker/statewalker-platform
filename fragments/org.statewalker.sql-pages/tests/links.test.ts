// Where a page's links lead: they come from data.

import { expect, test } from "vitest";
import { actionOf, placeOf } from "../src/links.js";

const PAGE = "resource://notes/a b/costs.sql";
test.each([
  ["https://example.org/x?y=1", { href: "https://example.org/x?y=1" }],
  ["mailto:ada@example.org", { href: "mailto:ada@example.org" }],
  ["items.sql", { file: "resource://notes/a b/items.sql" }],
  ["./more/items.sql", { file: "resource://notes/a b/more/items.sql" }],
  ["../plan #1.md", { file: "resource://notes/plan %231.md" }],
  ["/plan.md", { file: "resource://notes/plan.md" }],
  ["../../other/secret.md", undefined],
  ["javascript:alert(1)", undefined],
  [" JavaScript:alert(1)", undefined],
  ["data:text/html,<b>", undefined],
  ["resource://other/secret.md", undefined],
  ["//example.org", undefined],
  ["https://", undefined],
  ["", undefined],
])("%s", (link, place) => {
  expect(placeOf(PAGE, link)).toEqual(place);
});

test.each([
  ["add.action.ts", "a b/add.action.ts"],
  ["actions/add.action.js", "a b/actions/add.action.js"],
  ["/actions/add.action.ts", "actions/add.action.ts"],
  ["add.ts", undefined],
  ["action.ts", undefined],
  ["add.action.ts.md", undefined],
  ["../../other/add.action.ts", undefined],
  ["https://example.org/add.action.ts", undefined],
  ["", undefined],
])("the action %s", (link, action) => {
  expect(actionOf(PAGE, "resource://notes", link)).toBe(action);
});

test("an action of a project in the same storage, but not the page's, is none", () => {
  const project = "resource://notes/a b";
  expect(actionOf(PAGE, project, "add.action.ts")).toBe("add.action.ts");
  expect(actionOf(PAGE, project, "../other/add.action.ts")).toBeUndefined();
});
