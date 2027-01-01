// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id with its title, output and descriptions, its tokens are plain data, and New Note keeps
// apps/notes' key; the package pairs its runtime half with its server part.

import { fragmentPackage } from "@statewalker/core.host.node/testing";
import {
  contractProblems,
  declaredContributions,
  type MenuContribution,
} from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import runtimeHalf from "../src/index.js";

const fragment = await fragmentPackage(new URL("..", import.meta.url));

test("the fragment is org.statewalker.notes, its api's ID", () => {
  expect(api.ID).toBe("org.statewalker.notes");
  expect(fragment.id).toBe(api.ID);
});

test("every command the api names is under the fragment's id", () => {
  const keys = Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown })
    .filter((v) => typeof v === "object" && v?.kind === "command")
    .map((v) => v.id);
  expect(keys.length).toBe(17);
  for (const key of keys) expect(String(key).startsWith(`${api.ID}/`), String(key)).toBe(true);
});

test("every command declares its title, its output and descriptions (statewalker/statewalker-root#1012)", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data: api.json is them as JSON", () => {
  for (const [name, value] of Object.entries(api))
    if (typeof value !== "function") expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});

test("New Note has apps/notes' key, Ctrl+Alt+N (N3a), and its menu items as before", () => {
  const menus = (fragment.contributes ?? []).flatMap(
    (c) => (c as { menus?: MenuContribution[] }).menus ?? [],
  );
  const items = menus.map((m) => `${m.menu}: ${m.title} (${m.command.split("/")[1]})`);
  expect(items).toEqual([
    "file: New Note… (new-note)",
    "system.workbench/statusbar: New Note… (new-note)",
    "view: Notes (show)",
    "system.workbench/activitybar: Notes (show)",
    "view: Links (show-links)",
    "view: Tags (show-tags)",
    "view: Map of Links (show-map)",
    "file: Today's Note (daily-note)",
  ]);
  expect(menus.find((m) => m.command === api.NewNote.id)?.key).toBe("Ctrl+Alt+N");
});

test("the runtime half stands alone; the package pairs it with its server part", () => {
  expect(runtimeHalf.server).toBeUndefined();
  expect(runtimeHalf.version).toBeUndefined();
  expect(declaredContributions(runtimeHalf)?.map((c) => c.kind)).toEqual([
    "adapter",
    "command",
    "command",
    "command",
    "command",
    "command",
    "command",
    "command",
    "viewType",
    // the help
    "adapter",
    // the links: the chain's step, what follows moved files, three commands and the panel;
    "adapter",
    "adapter",
    "command",
    "command",
    "command",
    "viewType",
    // those of one note, under it
    "command",
    "viewType",
    "filling",
    // the tags
    "adapter",
    "command",
    "command",
    "command",
    "viewType",
    // the map of links
    "command",
    "command",
    "viewType",
    // the daily note
    "command",
    "settingsGroup",
    "setting",
    "setting",
    "setting",
    "setting",
    "setting",
    "setting",
    "setting",
  ]);
  expect(Object.keys(fragment.server ?? {})).toEqual([
    "kept",
    "add",
    "remove",
    "filed",
    "added",
    "gone",
  ]);
});
