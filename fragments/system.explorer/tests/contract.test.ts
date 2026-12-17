// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id, and the client half and assets it declares are files of the package.

import { existsSync } from "node:fs";
import { Delete } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";

const src = new URL("../src/", import.meta.url);

test("the fragment is system.explorer, its api's ID", () => {
  expect(api.ID).toBe("system.explorer");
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

test("Copy Path's menu items have the page copy the path (statewalker-root#831, N3a)", async () => {
  const { menus } = await import("../src/menus.js");
  const { CopyPath } = await import("@statewalker/system.files/api");
  const items = menus().filter((m) => (m as { command?: string }).command === CopyPath.id);
  expect(items.length).toBe(2);
  for (const item of items) expect((item as { page?: string }).page).toBe("copy");
});

test("its Delete items say they destroy, so the page needs no command id to draw them so", () => {
  const contributions = fragment.contributes?.({} as never) ?? [];
  const deletes = contributions.filter((c) => c.kind === "menu" && c.command === Delete.id);
  expect(deletes.length).toBeGreaterThan(1);
  for (const d of deletes) expect(d.kind === "menu" && d.destructive).toBe(true);
});
