// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id, and none is exposed to agents (no agent drives a session).

import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";

test("the fragment is org.statewalker.assistant; its commands are under it, none for agents", () => {
  expect(fragment.id).toBe(api.ID);
  const commands = Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown; expose?: unknown })
    .filter((v) => typeof v === "object" && v?.kind === "command");
  expect(commands.length).toBe(4);
  for (const c of commands) {
    expect(String(c.id).startsWith(`${api.ID}/`), String(c.id)).toBe(true);
    expect(c.expose, String(c.id)).toBeUndefined();
  }
});
