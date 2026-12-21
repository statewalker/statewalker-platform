// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id, none is exposed to agents or MCP (a grant is the owner's to give), and setting the
// grant needs the owner's level; every command has its title, output and descriptions, its tokens
// are plain data, and its menu items are as before.

import { contractProblems, type MenuContribution } from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";

const commands = () =>
  Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown; expose?: unknown })
    .filter((v) => typeof v === "object" && v?.kind === "command");

test("the fragment is org.statewalker.sandbox, its api's ID", () => {
  expect(api.ID).toBe("org.statewalker.sandbox");
  expect(fragment.id).toBe(api.ID);
});

test("every command the api names is under the fragment's id, and none is a tool", () => {
  expect(commands().length).toBeGreaterThan(0);
  for (const c of commands()) {
    expect(String(c.id).startsWith(`${api.ID}/`), String(c.id)).toBe(true);
    expect(c.expose ?? [], String(c.id)).toEqual([]);
  }
});

test("setting the grant needs the owner's level", () => {
  expect(api.SetGrant.access).toBe("admin");
  expect(api.GetGrant.access).toBe("read");
});

test("its client half declares the iframe's runtime, and its asset the iframe's page", () => {
  expect(fragment.client?.entries).toEqual({ runtime: "../client/runtime.ts" });
  expect(fragment.assets).toEqual(["frame.html"]);
});

test("every command declares its title, its output and descriptions (statewalker/statewalker-root#1012)", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data: api.json is them as JSON", () => {
  for (const [name, value] of Object.entries(api))
    expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});

test("its menu items are as before", () => {
  const menus = (fragment.contributes?.({} as never) ?? []).flatMap(
    (c) => (c as { menus?: MenuContribution[] }).menus ?? [],
  );
  expect(menus.map((m) => `${m.menu}: ${m.title} (${m.command.split("/")[1]}, ${m.icon})`)).toEqual(
    [
      "view: Sandbox (show, app-window)",
      "system.workbench/activitybar: Sandbox (show, app-window)",
    ],
  );
});
