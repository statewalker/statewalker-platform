// Where a page's links lead: they come from data.

import { expect, test } from "vitest";
import { placeOf } from "../src/links.js";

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
