// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id with its title, output and descriptions, none is exposed to agents, its menu items are
// as before, and a turn runs through the assistant's RunTurn.

import { contractProblems, type MenuContribution } from "@statewalker/core.kernel";
import { RunTurn } from "@statewalker/fragment.assistant/api";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import { titleOf } from "../src/commands.js";
import fragment from "../src/index.js";

const commands = () =>
  Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown; expose?: unknown[] })
    .filter((v) => typeof v === "object" && v?.kind === "command");

test("the fragment is org.statewalker.chat, its api's ID", () => {
  expect(api.ID).toBe("org.statewalker.chat");
  expect(fragment.id).toBe(api.ID);
});

test("every command the api names is under the fragment's id, and none is an agent's", () => {
  expect(commands().length).toBeGreaterThan(5);
  for (const c of commands()) {
    expect(String(c.id).startsWith(`${api.ID}/`), String(c.id)).toBe(true);
    expect(c.expose ?? []).toEqual([]);
  }
});

test("it requires the assistant's turn", () => {
  expect(fragment.requires).toContain(RunTurn);
});

test("a session is named by its first message's first line, at most 60 characters", () => {
  expect(titleOf("  plan my week\nthen more")).toBe("plan my week");
  expect(titleOf("x".repeat(80))).toBe(`${"x".repeat(59)}…`);
});

test("every command declares its title, its output and descriptions (statewalker/statewalker-root#1012)", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data: api.json is them as JSON", () => {
  for (const [name, value] of Object.entries(api))
    if (typeof value !== "function") expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});

test("its menu items and key are as before", () => {
  const menus = (fragment.contributes?.({} as never) ?? []).flatMap(
    (c) => (c as { menus?: MenuContribution[] }).menus ?? [],
  );
  expect(menus.map((m) => [m.menu, m.title, m.command, m.group, m.icon, m.key])).toEqual([
    ["file", "New Chat", api.NewSession.id, "2", undefined, "Ctrl+Alt+C"],
    ["view", "Chats", api.ShowSessions.id, "5", "messages-square", undefined],
  ]);
});
