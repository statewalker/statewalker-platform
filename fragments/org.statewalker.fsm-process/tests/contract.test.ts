// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id, and the client half and assets it declares are files of the package.

import { existsSync } from "node:fs";
import * as engine from "@statewalker/fsm.process";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";

const src = new URL("../src/", import.meta.url);

test("the fragment is org.statewalker.fsm-process, its api's ID", () => {
  expect(api.ID).toBe("org.statewalker.fsm-process");
  expect(fragment.id).toBe(api.ID);
});

test("every command the api names is under the fragment's id", () => {
  const keys = Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown })
    .filter((v) => typeof v === "object" && v?.kind === "command")
    .map((v) => v.id);
  for (const key of keys) expect(String(key).startsWith(`${api.ID}/`), String(key)).toBe(true);
});

test("its client half and assets are in the package", () => {
  if (fragment.client)
    expect(existsSync(new URL(fragment.client.source, src)), fragment.client.source).toBe(true);
  for (const asset of fragment.assets ?? [])
    expect(existsSync(new URL(`assets/${asset}`, src)), asset).toBe(true);
});

test("the debugger's contract is the engine's: panels, components, fields and actions", () => {
  expect(api.DEBUGGER_PANELS).toEqual(engine.DEBUGGER_PANELS);
  expect(api.DEBUGGER_PANEL_NAMES).toEqual(engine.DEBUGGER_PANEL_NAMES);
  expect(api.DEBUGGER_FIELDS).toEqual(engine.DEBUGGER_FIELDS);
  expect(api.DEBUGGER_ACTIONS).toEqual(engine.DEBUGGER_ACTIONS);
});

test("it holds no API key: no secret setting, no vault, no provider's header (statewalker-root#789)", async () => {
  const { readdir, readFile } = await import("node:fs/promises");
  // its settings name no key, token or secret, and their defaults hold none
  for (const [key, value] of Object.entries(fragment.settings ?? {})) {
    expect(key).not.toMatch(/key|token|secret|password|endpoint/i);
    expect(String(value)).toMatch(/^(apps|examples|scripted|model)$/);
  }
  // it requires no vault, and its code reads none, sends no authorization and holds no endpoint:
  // the model proxy's runtime half steps the provider (src/model.ts)
  expect((fragment.requires ?? []).map((t) => t.id)).not.toContain("runtime/vault");
  for (const name of await readdir(src)) {
    if (!name.endsWith(".ts")) continue;
    const code = await readFile(new URL(name, src), "utf8");
    expect(code, name).not.toMatch(/\bVault\b|vaultRef|authorization|Bearer|fetch\(/);
  }
  const pkg = JSON.parse(await readFile(new URL("../package.json", src), "utf8"));
  expect(JSON.stringify(pkg)).not.toMatch(/api[-_]?key|secret|Bearer/i);
});
