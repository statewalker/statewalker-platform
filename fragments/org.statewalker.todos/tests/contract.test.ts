// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id, and agents get list and add but never clear.

import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";

test("the fragment is org.statewalker.todos, its api's ID", () => {
  expect(fragment.id).toBe(api.ID);
});

test("every command is under the fragment's id; agents get list and add, not clear", () => {
  const commands = Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown })
    .filter((v) => typeof v === "object" && v?.kind === "command");
  for (const c of commands) expect(String(c.id).startsWith(`${api.ID}/`), String(c.id)).toBe(true);
  expect(api.ListTodos.expose).toContain("agent");
  expect(api.AddTodo.expose).toContain("agent");
  expect(api.ClearTodos.expose).toBeUndefined();
});
