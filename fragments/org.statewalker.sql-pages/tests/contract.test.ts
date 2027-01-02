// The fragment's contract: its commands are its own and only read, its tokens are plain data.

import { contractProblems, declaredContributions } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import pages from "../src/index.js";

test("its commands only read; agents have what a page shows, a view is opened for a person", () => {
  expect(pages.id).toBe(api.ID);
  expect(contractProblems(api)).toEqual([]);
  expect(api.ReadPage).toMatchObject({
    id: `${api.ID}/read`,
    access: "read",
    expose: ["agent", "mcp"],
  });
  expect(api.OpenPage).toMatchObject({ id: `${api.ID}/open`, access: "read" });
  expect((api.OpenPage as { expose?: unknown }).expose).toBeUndefined();
});

test("its tokens are plain data", () => {
  for (const [name, value] of Object.entries(api))
    expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});

test("it has no server part: its commands, its view, a file's action and its help", () => {
  expect(pages.server).toBeUndefined();
  expect(declaredContributions(pages)?.map((c) => c.kind)).toEqual([
    "command",
    "command",
    "viewType",
    "adapter",
    "adapter",
    "adapter",
  ]);
});
