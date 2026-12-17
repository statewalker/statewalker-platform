// The fragment's contract as a package: its id is its api's ID, and every command it names is
// under that id.

import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";

test("the fragment is org.statewalker.notes, its api's ID", () => {
  expect(api.ID).toBe("org.statewalker.notes");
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

test("New Note has apps/notes' key, Ctrl+Alt+N (N3a)", async () => {
  const { menus } = await import("../src/commands.js");
  const item = menus().find((m) => m.command === api.NewNote.id);
  expect(item?.key).toBe("Ctrl+Alt+N");
});
