// The fragment's contract: its id is its api's ID, its command declares what it takes and answers and
// may be shown in a text, its tokens are plain data.

import { contractProblems, declaredContributions } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import charts from "../src/index.js";

test("the command is under the fragment's id, reads, and is shown in a text at once", () => {
  expect(charts.id).toBe(api.ID);
  expect(api.DrawChart).toMatchObject({
    id: `${api.ID}/chart`,
    access: "read",
    embed: "at-once",
    embedIn: "page",
  });
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data", () => {
  for (const [name, value] of Object.entries(api))
    expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});

test("it has no server part: its command, the view of its answer, the maker, a file's action, its help", () => {
  expect(charts.server).toBeUndefined();
  expect(declaredContributions(charts)?.map((c) => c.kind)).toEqual([
    "command",
    "viewType",
    "command",
    "viewType",
    "adapter",
    "adapter",
  ]);
});
