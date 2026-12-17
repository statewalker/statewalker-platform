// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id, and agents reach greet and the count.

import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";

test("the fragment is org.statewalker.hello, its api's ID", () => {
  expect(api.ID).toBe("org.statewalker.hello");
  expect(fragment.id).toBe(api.ID);
});

test("every command the api names is under the fragment's id; greet and the count reach agents", () => {
  const commands = Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown; expose?: string[] })
    .filter((v) => typeof v === "object" && v?.kind === "command");
  expect(commands.length).toBe(3);
  for (const c of commands) expect(String(c.id).startsWith(`${api.ID}/`), String(c.id)).toBe(true);
  expect(api.Greet.expose).toEqual(["agent", "mcp"]);
  expect(api.CountGreetings.expose).toEqual(["agent", "mcp"]);
});
