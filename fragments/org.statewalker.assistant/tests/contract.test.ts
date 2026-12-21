// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id with its title, output and descriptions, only ask-user and get-context are exposed to
// agents (no agent drives a session), its menu items are as before, and its Chat view's tab is its
// view type's (no client half).

import {
  contractProblems,
  type MenuContribution,
  type ViewTypeContribution,
} from "@statewalker/core.kernel";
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

test("every command declares its title, its output and descriptions (statewalker/statewalker-root#1012)", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data: api.json is them as JSON", () => {
  for (const [name, value] of Object.entries(api))
    if (typeof value !== "function") expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});

test("its menu items are as before; no client half: the Chat tab is the view type's", () => {
  const contributions = fragment.contributes?.({} as never) ?? [];
  const menus = contributions.flatMap((c) => (c as { menus?: MenuContribution[] }).menus ?? []);
  expect(menus.map((m) => [m.menu, m.title, m.command, m.icon, m.group])).toEqual([
    ["file", "New Session", api.ClearSession.id, undefined, "2"],
    ["view", "Chat", api.ShowChat.id, "book-open", "5"],
  ]);
  expect(fragment.client).toBeUndefined();
  const type = contributions.find((c): c is ViewTypeContribution => c.kind === "viewType");
  expect(type).toMatchObject({ type: api.CHAT_TYPE, title: "Chat", icon: "messages-square" });
});
