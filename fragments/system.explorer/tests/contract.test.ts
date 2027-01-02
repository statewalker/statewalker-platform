// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id and declares its title, output and descriptions, its tokens are plain data, its own
// commands carry their menu items, and the client half and assets it declares are files of the
// package.

import { existsSync, readFileSync } from "node:fs";
import { contractProblems } from "@statewalker/core.sdk";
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
  const contributions = fragment.contributes ?? [];
  const deletes = contributions.filter((c) => c.kind === "menu" && c.command === Delete.id);
  expect(deletes.length).toBeGreaterThan(1);
  for (const d of deletes) expect(d.kind === "menu" && d.destructive).toBe(true);
});

test("every command declares its title, its output and descriptions (statewalker/statewalker-root#1004)", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data: api.json is them as JSON", () => {
  for (const [name, value] of Object.entries(api))
    if (typeof value === "object") expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});

test("its own commands carry their menu items, as before (titles, groups, keys, icons)", () => {
  const contributions = fragment.contributes ?? [];
  const items = contributions.flatMap((c) =>
    c.kind === "command" ? (c.menus ?? []) : c.kind === "menu" ? [c] : [],
  );
  const own = (id: string) =>
    items
      .filter((m) => m.command === id)
      .map(({ menu, title, group, key, icon, when }) => ({ menu, title, group, key, icon, when }));
  expect(own(api.ShowExplorer.id)).toEqual([
    {
      menu: "view",
      title: "Explorer",
      group: undefined,
      key: "Alt+E",
      icon: "files",
      when: undefined,
    },
  ]);
  expect(own(api.Properties.id)).toEqual([
    {
      menu: "view",
      title: "File Properties",
      group: undefined,
      key: "Alt+Enter",
      icon: "info",
      when: undefined,
    },
  ]);
  expect(own(api.FileInfo.id)).toEqual([
    {
      menu: api.CONTEXT_MENU,
      title: "File Properties",
      group: "about",
      key: undefined,
      icon: "info",
      when: ["file", "directory", "mount"],
    },
  ]);
  expect(own(api.NewExplorer.id).map((m) => [m.menu, m.title])).toEqual([
    ["file", "New Explorer"],
    [api.CONTEXT_MENU, "Open in New Explorer"],
  ]);
  // the context menu's groups and the toolbar keep their order
  const of = (menu: string, group?: string) =>
    items.filter((m) => m.menu === menu && m.group === group).map((m) => m.command);
  expect(of(api.CONTEXT_MENU, "open")).toEqual([
    "system.files/open",
    "system.files/open-with",
    api.OpenPanel.id,
    api.NewExplorer.id,
  ]);
  expect(of(api.CONTEXT_MENU, "about").sort()).toEqual([
    api.FileInfo.id,
    "system.files/configure-default-editor",
  ]);
  // the toolbar's buttons, then what its "…" menu holds
  expect(of(api.TITLE_MENU)).toEqual([
    "system.files/new-file",
    "system.files/new-folder",
    api.CollapseAll.id,
  ]);
  expect(of(api.TITLE_MENU, "transfer")).toEqual(["system.files/upload", "system.files/download"]);
  expect(of(api.TITLE_MENU, "refresh")).toEqual([api.Refresh.id]);
});

// The amended declaration API (statewalker/statewalker-root#1020): its tokens and keys, built by
// `declare(ID)` from core.sdk's schemas, equal those it declared before (`commandToken(\`${ID}/…\`,
// …)` with Valibot), kept in tests/fixtures/api-before.json.
test("its tokens and keys are those of the API before declare(ID) and s.*", () => {
  const before = JSON.parse(
    readFileSync(new URL("./fixtures/api-before.json", import.meta.url), "utf8"),
  ) as Record<string, unknown>;
  const now = api as Record<string, unknown>;
  expect(
    Object.keys(now)
      .filter((k) => typeof now[k] !== "function")
      .sort(),
  ).toEqual(Object.keys(before).sort());
  for (const [name, value] of Object.entries(before))
    expect(JSON.parse(JSON.stringify(now[name])), name).toEqual(value);
});
