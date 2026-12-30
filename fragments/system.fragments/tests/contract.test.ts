// The fragment's contract: its commands, who may run them, and that an agent looks and proposes only.

import { contractProblems } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragments from "../src/index.js";

const commands = Object.values(api).filter(
  (v) => typeof v === "object" && "input" in v,
) as (typeof api.ListFragments)[];

test("only the owner changes something, and no agent gets a command that does", () => {
  expect(fragments.id).toBe(api.ID);
  const by = (pick: (c: (typeof commands)[number]) => boolean) =>
    commands.filter(pick).map((c) => c.id.slice(api.ID.length + 1));
  expect(by((c) => c.access === "admin").sort()).toEqual([
    "add-repository",
    "block",
    "dismiss",
    "install",
    "remove",
    "remove-repository",
    "rollback",
  ]);
  expect(by((c) => !!c.expose?.length).sort()).toEqual([
    "list",
    "plan",
    "proposals",
    "propose",
    "repositories",
    "search",
  ]);
});

test("every command declares its title, its output and descriptions; tokens are plain data", () => {
  expect(contractProblems(api)).toEqual([]);
  for (const c of commands) expect(JSON.parse(JSON.stringify(c))).toEqual(c);
});
