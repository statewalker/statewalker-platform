// The workbench fragment's contract: its id is its api's ID, and every command and setting it
// names is a key under that id.

import { expect, test } from "vitest";
import * as api from "../src/api.js";
import workbench from "../src/index.js";

test("the fragment is system.workbench, its api's ID", () => {
  expect(api.ID).toBe("system.workbench");
  expect(workbench.id).toBe(api.ID);
});

test("every command and setting the api names is under the fragment's id", () => {
  const keys = Object.values(api)
    .map((v) => (typeof v === "object" && v && "id" in v ? (v as { id: string }).id : undefined))
    .filter((k): k is string => typeof k === "string");
  expect(keys.length).toBeGreaterThan(5);
  for (const key of [...keys, api.THEME_SETTING])
    expect(key.startsWith(`${api.ID}/`), key).toBe(true);
});
