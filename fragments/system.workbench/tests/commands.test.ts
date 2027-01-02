// The workbench's commands through the runtime's checks (ADR fragment-declaration-api): a refused
// input is `invalid-input`, a declared failure keeps its code and data, and the menu items and
// keys are where they were.

import { testApplication } from "@statewalker/core.host.node/testing";
import { contribute, Registry } from "@statewalker/core.sdk";
import l10n from "@statewalker/system.l10n";
import { expect, test } from "vitest";
import { Notify, SetLanguage, SetSetting, THEME_SETTING, ToggleTheme } from "../src/api.js";
import workbench from "../src/index.js";
import texts from "../src/l10n/index.js";

const app = () => testApplication([workbench, l10n], { owner: "alice" });

test("set-setting refuses a key that names no fragment's setting; it sets one that does", async () => {
  const a = await app();
  await expect(a.run(SetSetting, { key: "theme", value: "dark" })).rejects.toMatchObject({
    code: "invalid-input",
  });
  await expect(
    a.run(SetSetting, { key: "system.workbench/theme", value: "dark", scope: "profile" }),
  ).rejects.toMatchObject({ code: "invalid-input" });
  expect(await a.run(SetSetting, { key: "system.workbench/theme", value: "dark" })).toEqual({
    key: "system.workbench/theme",
  });
  expect(await a.run(ToggleTheme)).toEqual({ theme: "light" });
  // as the system's: the page says which one is on show
  await a.run(SetSetting, { key: THEME_SETTING, value: "system", scope: "user" });
  expect(await a.run(ToggleTheme, { shown: "dark" })).toEqual({ theme: "light" });
  await a.run(SetSetting, { key: THEME_SETTING, value: "system", scope: "user" });
  // their own before the workspace's, which is dark
  expect(await a.run(ToggleTheme, { shown: "light" })).toEqual({ theme: "dark" });
}, 60_000);

test("set-language: a tag that is none, or no page to ask on, is a declared failure", async () => {
  const a = await app();
  await expect(a.run(SetLanguage, { locale: "not a tag" })).rejects.toMatchObject({
    code: "not-a-language",
    data: { locale: "not a tag" },
  });
  // no locale given, and no page open to ask it on: the caller gives it instead
  await expect(a.run(SetLanguage, {})).rejects.toMatchObject({ code: "no-page" });
  expect(await a.run(SetLanguage, { locale: "fr-ca" })).toEqual({ locale: "fr-CA" });
}, 60_000);

test("notify takes a level and a message of 1 to 2000 characters", async () => {
  const a = await app();
  expect(await a.run(Notify, { message: "Hi" })).toEqual({ ok: true });
  for (const args of [
    { message: " " },
    { message: "x".repeat(2001) },
    { message: "a", level: "loud" },
  ])
    await expect(a.run(Notify, args), JSON.stringify(args)).rejects.toMatchObject({
      code: "invalid-input",
    });
}, 60_000);

test("its menu items and keys, and the groups of the View menu", () => {
  const registry = new Registry();
  contribute(registry, workbench, async () => undefined, {} as never);
  expect(registry.menus("view")).toEqual([
    {
      command: "system.workbench/toggle-theme",
      access: "read",
      title: "Toggle Dark Mode",
      menu: "view",
      group: "appearance",
      icon: "sun-moon",
      source: "system.workbench",
    },
    {
      command: "system.workbench/set-language",
      access: "write",
      title: "Display Language…",
      menu: "view",
      group: "appearance",
      icon: "asset:language.svg",
      source: "system.workbench",
    },
    {
      command: "system.workbench/outline",
      access: "read",
      title: "Outline",
      menu: "view",
      group: "files",
      order: 2,
      icon: "list-tree",
      source: "system.workbench",
    },
    {
      command: "system.workbench/properties",
      access: "read",
      title: "Properties",
      menu: "view",
      group: "files",
      order: 3,
      icon: "sliders-horizontal",
      source: "system.workbench",
    },
  ]);
  expect(registry.menus("file")).toEqual([
    {
      command: "system.workbench/settings",
      access: "write",
      title: "Settings",
      menu: "file",
      group: "settings",
      key: "Ctrl+,",
      icon: "settings",
      source: "system.workbench",
    },
    {
      source: "system.workbench",
      command: "system.workbench/move-application",
      title: "Move This Application…",
      access: "write",
      menu: "file",
      group: "settings",
    },
  ]);
  expect(registry.menuGroups("view").map((g) => g.id)).toEqual([
    "layout",
    "reading",
    "pages",
    "changes",
    "zoom",
    "beside",
    "cells",
    "folds",
    "history",
    "commands",
    "files",
    "notes",
    "assistant",
    "sharing",
    "development",
    "activity",
    "appearance",
  ]);
});

test("a declared failure's message is in the caller's language (its error.<code> text)", async () => {
  const a = await testApplication([workbench, texts, l10n], {
    owner: "alice",
    settings: { "system.l10n/locale": "fr" },
  });
  await expect(a.run(SetLanguage, { locale: "x y" })).rejects.toMatchObject({
    code: "not-a-language",
    message: "Pas une étiquette de langue : « x y »",
  });
}, 60_000);
