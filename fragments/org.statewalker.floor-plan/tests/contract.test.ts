// The fragment's contract as a package: its id is its api's ID, its command is under it, and its
// tokens are plain data.

import { fragmentPackage } from "@statewalker/core.host.node/testing";
import { contractProblems, declaredContributions } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import runtimeHalf from "../src/index.js";

test("the fragment is its api's ID, and its command is under it", async () => {
  const fragment = await fragmentPackage(new URL("..", import.meta.url));
  expect(fragment.id).toBe(api.ID);
  expect(api.ShowPlan.id).toBe(`${api.ID}/show`);
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data, and its runtime half stands alone", () => {
  for (const [name, value] of Object.entries(api))
    expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
  expect(runtimeHalf.server).toBeUndefined();
  expect(declaredContributions(runtimeHalf)?.length).toBeGreaterThan(0);
});
