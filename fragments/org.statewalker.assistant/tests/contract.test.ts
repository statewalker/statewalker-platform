// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id, and only ask-user and get-context are exposed to agents (no agent drives a session).

import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";

test("the fragment is org.statewalker.assistant; its commands are under it, only ask-user and get-context for agents", () => {
  expect(fragment.id).toBe(api.ID);
  const commands = Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown; expose?: unknown })
    .filter((v) => typeof v === "object" && v?.kind === "command");
  expect(commands.length).toBe(10); // turn among them, for another fragment's sessions (A8); approvals, answer and stop (#941)
  for (const c of commands) expect(String(c.id).startsWith(`${api.ID}/`), String(c.id)).toBe(true);
  expect(
    commands
      .filter((c) => c.expose)
      .map((c) => String(c.id))
      .sort(),
  ).toEqual([`${api.ID}/ask-user`, `${api.ID}/get-context`]);
});
