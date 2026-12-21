// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id, its contract is complete and plain data, its menu item is the command's, and a session
// name is a DNS label, the same for the same member and project.

import { contractProblems } from "@statewalker/core.kernel";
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

test("every command declares its title, its output and descriptions (statewalker/statewalker-root#1004)", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data: api.json is them as JSON", () => {
  for (const [name, value] of Object.entries(api))
    if (typeof value !== "function") expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});

test("its menu item is its command's declaration: View > Preview", () => {
  const show = fragment
    .contributes?.({} as never)
    .find((c) => c.kind === "command" && c.id === api.ShowPreview.id) as
    | { title?: string; menus?: object[] }
    | undefined;
  expect(show?.title).toBe("Preview");
  expect(show?.menus).toEqual([
    {
      kind: "menu",
      command: api.ShowPreview.id,
      menu: "view",
      title: "Preview",
      group: "5",
      icon: "play",
    },
  ]);
});
