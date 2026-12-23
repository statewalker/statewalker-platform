// The fragment's contract: its id, its commands (none an agent's), plain tokens, a view per member.

import { contractProblems } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import members from "../src/index.js";

const commands = [
  api.ListMembers,
  api.SetRole,
  api.RemoveMember,
  api.LeaveTeam,
  api.ShowTeam,
  api.ListInvitations,
  api.CancelInvitation,
  api.ShowInvitations,
];

test("its commands are under its id, only an admin changes the list, and no agent gets one", () => {
  expect(members.id).toBe(api.ID);
  expect(commands.map((c) => [c.id, c.access, c.expose ?? []])).toEqual([
    ["system.members/list", "read", []],
    ["system.members/set-role", "admin", []],
    ["system.members/remove", "admin", []],
    ["system.members/leave", "read", []],
    ["system.members/show", "read", []],
    ["system.members/invitations", "admin", []],
    ["system.members/cancel-invitation", "admin", []],
    ["system.members/show-invitations", "admin", []],
  ]);
});

test("every command declares its title, its output and descriptions; tokens are plain data", () => {
  expect(contractProblems(api)).toEqual([]);
  for (const c of commands) expect(JSON.parse(JSON.stringify(c))).toEqual(c);
});

test("no two members share a view", () => {
  const users = ["Alice", "alice", "a/b", "a-b", "ann@x.com"];
  expect(new Set(users.map(api.teamView)).size).toBe(users.length);
});
