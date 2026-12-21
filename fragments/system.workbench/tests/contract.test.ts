// The workbench's contract as a package (ADR fragment-declaration-api): every command it names is
// under its id and declares its title, its output and descriptions; its tokens are plain data.

import { contractProblems } from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";

test("the fragment is system.workbench, its api's ID; its commands are under it", () => {
  expect(fragment.id).toBe("system.workbench");
  const commands = Object.values(api).filter(
    (v) => typeof v === "object" && (v as { kind?: string })?.kind === "command",
  ) as { id: string }[];
  expect(commands.length).toBe(6);
  for (const c of commands) expect(c.id.startsWith(`${api.ID}/`), c.id).toBe(true);
});

test("every command declares its title, its output and descriptions (statewalker/statewalker-root#1004)", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data: api.json is them as JSON", () => {
  for (const [name, value] of Object.entries(api))
    if (typeof value === "object") expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});
