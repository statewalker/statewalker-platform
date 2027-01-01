// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id with its title, output and descriptions, none is exposed to agents (sharing a machine's
// services is its owner's act), its tokens are plain data and its menu items are as before.

import { readFileSync } from "node:fs";
import { fragmentPackage } from "@statewalker/core.host.node/testing";
import {
  contractProblems,
  declaredContributions,
  type MenuContribution,
} from "@statewalker/core.sdk";
import { L10n } from "@statewalker/system.l10n/api";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import runtimeHalf from "../src/index.js";

const fragment = await fragmentPackage(new URL("..", import.meta.url));

const commands = () =>
  Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown; expose?: unknown[] })
    .filter((v) => typeof v === "object" && v?.kind === "command");

test("the fragment is org.statewalker.peershare, its api's ID", () => {
  expect(api.ID).toBe("org.statewalker.peershare");
  expect(fragment.id).toBe(api.ID);
});

test("every command the api names is under the fragment's id, and none is an agent's", () => {
  expect(commands().length).toBe(10);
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
  const menus = (declaredContributions(runtimeHalf) ?? []).flatMap(
    (c) => (c as { menus?: MenuContribution[] }).menus ?? [],
  );
  expect(menus.map((m) => `${m.menu}: ${m.title} (${m.command.split("/")[1]}, ${m.icon})`)).toEqual(
    ["view: PeerShare (show, share-2)", "view: PeerShare Invite (guest, user-plus)"],
  );
});

// its tokens built by `declare(ID)` from core.sdk's schemas are, byte for byte, those of the API
// before it (`commandToken(\`${ID}/…\`, { input: json(v.strictObject(…)) })`, in Valibot),
// kept in tests/fixtures/api-before.json; what changed on purpose since is changed there too (the
// refusal `name-taken`, the title of `toggle-service`)
test("its tokens are byte for byte those of the API before declare(ID) and core.sdk's schemas", () => {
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
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  expect(fragment.version).toBe(pkg.version);
  expect(Object.keys(fragment.server ?? {})).toEqual([
    "sharer",
    "setName",
    "add",
    "edit",
    "remove",
    "restore",
    "toggle",
    "setDefault",
  ]);
});
