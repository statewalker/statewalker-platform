// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id, none is exposed to agents or MCP (a grant is the owner's to give), and setting the
// grant needs the owner's level; every command has its title, output and descriptions, its tokens
// are plain data, and its menu items are as before.

import { readFileSync } from "node:fs";
import { fragmentPackage } from "@statewalker/core.host.node/testing";
import {
  contractProblems,
  declaredContributions,
  type MenuContribution,
} from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import runtimeHalf from "../src/index.js";

const fragment = await fragmentPackage(new URL("..", import.meta.url));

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
  const menus = (declaredContributions(runtimeHalf) ?? []).flatMap(
    (c) => (c as { menus?: MenuContribution[] }).menus ?? [],
  );
  expect(menus.map((m) => `${m.menu}: ${m.title} (${m.command.split("/")[1]}, ${m.icon})`)).toEqual(
    [
      "view: Sandbox (show, app-window)",
      "system.workbench/activitybar: Sandbox (show, app-window)",
    ],
  );
});

// The tokens built by `declare(ID)` with the kernel's schemas equal those of the API before it
// (`commandToken(\`${ID}/…\`, { input: json(v.strictObject(…)) })` in Valibot), kept in
// tests/fixtures/api-before.json, byte for byte.
test("its tokens are byte for byte those of the API before declare(ID) and the kernel's schemas", () => {
  const before = JSON.parse(
    readFileSync(new URL("./fixtures/api-before.json", import.meta.url), "utf8"),
  ) as Record<string, unknown>;
  for (const [name, value] of Object.entries(before))
    expect(JSON.stringify((api as Record<string, unknown>)[name]), name).toBe(
      JSON.stringify(value),
    );
});

// The runtime half alone has no server part and no version; its contributions are data; the
// package's entries pair the halves, with its version.
test("the runtime half stands alone; the package pairs it with its server part and version", () => {
  expect(runtimeHalf.server).toBeUndefined();
  expect(runtimeHalf.version).toBeUndefined();
  expect(declaredContributions(runtimeHalf)?.map((c) => c.kind)).toEqual([
    "adapter",
    "viewType",
    "command",
    "command",
    "command",
  ]);
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  expect(fragment.version).toBe(pkg.version);
  expect(Object.keys(fragment.server ?? {})).toEqual(["grant", "setGrant"]);
});
