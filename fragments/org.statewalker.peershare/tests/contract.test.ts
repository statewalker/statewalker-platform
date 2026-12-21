// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id with its title, output and descriptions, none is exposed to agents (sharing a machine's
// services is its owner's act), its tokens are plain data and its menu items are as before.

import { contractProblems, type MenuContribution } from "@statewalker/core.kernel";
import { L10n } from "@statewalker/system.l10n/api";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";

const commands = () =>
  Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown; expose?: unknown[] })
    .filter((v) => typeof v === "object" && v?.kind === "command");

test("the fragment is org.statewalker.peershare, its api's ID", () => {
  expect(api.ID).toBe("org.statewalker.peershare");
  expect(fragment.id).toBe(api.ID);
});

test("every command the api names is under the fragment's id, and none is an agent's", () => {
  expect(commands().length).toBe(9);
  for (const c of commands()) {
    expect(String(c.id).startsWith(`${api.ID}/`), String(c.id)).toBe(true);
    expect(c.expose ?? []).toEqual([]);
  }
});

test("its settings: the relay and the Invite page, empty by default", () => {
  expect(fragment.settings).toEqual({ relay: "", "invite-page": "" });
  expect(fragment.requires).toContain(L10n);
});

test("a member's views have ids of their own", () => {
  expect(api.sharerView("Alice@Example")).toBe("peershare-sharer-alice-example");
  expect(api.guestView("bob")).toBe("peershare-guest-bob");
});

test("every command declares its title, its output and descriptions (statewalker/statewalker-root#1012)", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data: api.json is them as JSON", () => {
  for (const [name, value] of Object.entries(api))
    if (typeof value !== "function") expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});

test("its menu items are as before", () => {
  const menus = (fragment.contributes?.({} as never) ?? []).flatMap(
    (c) => (c as { menus?: MenuContribution[] }).menus ?? [],
  );
  expect(menus.map((m) => `${m.menu}: ${m.title} (${m.command.split("/")[1]}, ${m.icon})`)).toEqual(
    ["view: PeerShare (show, share-2)", "view: PeerShare Invite (guest, link)"],
  );
});
