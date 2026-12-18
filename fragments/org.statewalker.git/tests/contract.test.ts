// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id, and its default rules hide `.git` and the checkpoints from agents only.

import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";

test("the fragment is org.statewalker.git, its api's ID", () => {
  expect(api.ID).toBe("org.statewalker.git");
  expect(fragment.id).toBe(api.ID);
});

test("every command the api names is under the fragment's id", () => {
  const keys = Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown })
    .filter((v) => typeof v === "object" && v?.kind === "command")
    .map((v) => v.id);
  expect(keys.length).toBeGreaterThan(0);
  for (const key of keys) expect(String(key).startsWith(`${api.ID}/`), String(key)).toBe(true);
});

test("its default rules hide .git and the checkpoints from agents, and only from them", () => {
  expect(fragment.rules).toEqual([
    { path: "resource://**/.git", mode: "hidden", agent: true },
    { path: `resource://**/${api.CHECKPOINTS}`, mode: "hidden", agent: true },
  ]);
});
