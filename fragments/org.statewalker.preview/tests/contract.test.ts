// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id, and a session name is a DNS label, the same for the same member and project.

import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";

test("the fragment is org.statewalker.preview, its api's ID", () => {
  expect(api.ID).toBe("org.statewalker.preview");
  expect(fragment.id).toBe(api.ID);
});

test("every command the api names is under the fragment's id", () => {
  const keys = Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown })
    .filter((v) => typeof v === "object" && v?.kind === "command")
    .map((v) => v.id);
  expect(keys).toEqual([`${api.ID}/show`]);
});

test("a session's name is a DNS label, stable per member and project", () => {
  const a = api.sessionName("alice", "resource://w/web");
  expect(a).toMatch(/^pv-[a-z0-9]{1,8}$/);
  expect(api.sessionName("alice", "resource://w/web")).toBe(a);
  expect(api.sessionName("bob", "resource://w/web")).not.toBe(a);
});
