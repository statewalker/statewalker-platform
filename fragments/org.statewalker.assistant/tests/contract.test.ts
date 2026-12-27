// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id with its title, output and descriptions, only ask-user, choose-commands and get-context are exposed to
// agents (no agent drives a session), its menu items are as before, and its Chat view's tab is its
// view type's (no client half).

import { readFileSync } from "node:fs";
import { fragmentPackage } from "@statewalker/core.host.node/testing";
import {
  contractProblems,
  declaredContributions,
  type MenuContribution,
  type ViewTypeContribution,
} from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import runtimeHalf from "../src/index.js";
import { DEFAULTS } from "../src/session.js";

const fragment = await fragmentPackage(new URL("..", import.meta.url));

test("the fragment is org.statewalker.assistant; its commands are under it, only ask-user, choose-commands and get-context for agents", () => {
  expect(fragment.id).toBe(api.ID);
  const commands = Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown; expose?: unknown })
    .filter((v) => typeof v === "object" && v?.kind === "command");
  expect(commands.length).toBe(12); // turn among them, for another fragment's sessions (A8); approvals, answer and stop (#941)
  for (const c of commands) expect(String(c.id).startsWith(`${api.ID}/`), String(c.id)).toBe(true);
  expect(
    commands
      .filter((c) => c.expose)
      .map((c) => String(c.id))
      .sort(),
  ).toEqual([`${api.ID}/ask-user`, `${api.ID}/choose-commands`, `${api.ID}/get-context`]);
});

test("every command declares its title, its output and descriptions (statewalker/statewalker-root#1012)", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data: api.json is them as JSON", () => {
  for (const [name, value] of Object.entries(api))
    if (typeof value !== "function") expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});

test("its menu items are as before; no client half: the Chat tab is the view type's", () => {
  const contributions = fragment.contributes ?? [];
  const menus = contributions.flatMap((c) => (c as { menus?: MenuContribution[] }).menus ?? []);
  expect(menus.map((m) => [m.menu, m.title, m.command, m.icon, m.group])).toEqual([
    ["file", "New Session", api.ClearSession.id, undefined, "new"],
    ["view", "Chat", api.ShowChat.id, "book-open", "assistant"],
  ]);
  expect(fragment.client).toBeUndefined();
  const type = contributions.find((c): c is ViewTypeContribution => c.kind === "viewType");
  expect(type).toMatchObject({ type: api.CHAT_TYPE, title: "Chat", icon: "messages-square" });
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
  expect(Object.keys(fragment.server ?? {})).toEqual(["events", "append", "clear"]);
});

test("its settings declare the policy's defaults, those the gate falls back to", () => {
  expect(fragment.settings).toEqual(DEFAULTS);
});
