// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id with its title, output and descriptions, none is exposed to agents, its menu items are
// as before, and a turn runs through the assistant's RunTurn.

import { readFileSync } from "node:fs";
import { fragmentPackage } from "@statewalker/core.host.node/testing";
import {
  contractProblems,
  declaredContributions,
  type MenuContribution,
} from "@statewalker/core.sdk";
import { RunTurn } from "@statewalker/fragment.assistant/api";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import { titleOf } from "../src/commands.js";
import runtimeHalf from "../src/index.js";

const fragment = await fragmentPackage(new URL("..", import.meta.url));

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

test("its menu items and key", () => {
  const menus = (fragment.contributes ?? []).flatMap(
    (c) => (c as { menus?: MenuContribution[] }).menus ?? [],
  );
  expect(menus.map((m) => [m.menu, m.title, m.command, m.group, m.icon, m.key])).toEqual([
    ["file", "New Chat", api.NewSession.id, "new", undefined, "Ctrl+Alt+C"],
    ["system.workbench/start", "New Chat", api.StartChat.id, undefined, "square-pen", undefined],
    [
      "system.explorer/context",
      "Ask About This File",
      api.AskAbout.id,
      "open",
      "messages-square",
      undefined,
    ],
    ["view", "Changes to Review", api.ShowReviews.id, "assistant", "shield-check", undefined],
    ["view", "Chats", api.ShowSessions.id, "assistant", "messages-square", undefined],
  ]);
});

// the tokens built by `declare(ID)` from core.sdk's schemas equal those of the API before it
// (`commandToken(\`${ID}/…\`, { input: json(v.strictObject(…)) })`, in Valibot), kept in
// tests/fixtures/api-before.json, byte for byte
test("its tokens are byte for byte those of the API before declare(ID)", () => {
  const before = JSON.parse(
    readFileSync(new URL("./fixtures/api-before.json", import.meta.url), "utf8"),
  ) as Record<string, unknown>;
  for (const [name, value] of Object.entries(before))
    expect(JSON.stringify((api as Record<string, unknown>)[name]), name).toBe(
      JSON.stringify(value),
    );
});

test("the runtime half stands alone; the package pairs it with its server part and version", () => {
  expect(runtimeHalf.server).toBeUndefined();
  expect(runtimeHalf.version).toBeUndefined();
  expect(declaredContributions(runtimeHalf)?.length).toBeGreaterThan(0);
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  expect(fragment.version).toBe(pkg.version);
  expect(Object.keys(fragment.server ?? {})).toEqual([
    "list",
    "search",
    "create",
    "get",
    "find",
    "rename",
    "rest",
    "mode",
    "remove",
    "restore",
    "alarm",
    "events",
    "adopt",
    "append",
    "turned",
  ]);
});
