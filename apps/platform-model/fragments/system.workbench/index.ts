// PROTOTYPE fragment: workbench. The chrome apps/files gets from system.workbench and
// system.settings: menus (the menu bar, context menus, keys), dialogs and notifications for
// commands (the `Workbench` adapter), and the settings dialog. Everything is a view object
// (views.ts), so every connection sees the same dialog and may answer it; the page draws them.

import {
  command,
  defineFragment,
  menu,
  provide,
  setting,
  settingsGroup,
} from "../../src/model/fragment.ts";
import { Settings, Views } from "../../src/model/runtime-api.ts";
import { L10n, LOCALE_SETTING } from "../system.l10n/api.ts";
import {
  Notify,
  SETTINGS_VIEW,
  SetLanguage,
  SetSetting,
  ShowSettings,
  ShowWorkbench,
  THEME_SETTING,
  ToggleTheme,
  ID as WORKBENCH,
  WORKBENCH_VIEW,
  Workbench,
} from "./api.ts";
import { WORKBENCH_TYPE, WorkbenchState } from "./state.ts";
import { SETTINGS_TYPE, views } from "./views.ts";

const defaults = { theme: "light" };

export default defineFragment({
  id: WORKBENCH,
  version: "1.0.0",
  title: "Workbench",
  settings: defaults,
  // the badge on View > Display Language… ("EN"); each sidecar gives its own ("FR", "DE", "RU")
  assets: ["language.svg"],
  requires: [Views, Settings, L10n],
  contributes: () => [
    provide(Workbench, { level: "workspace", create: (ws) => new WorkbenchState(ws) }),
    ...views(),
    command(
      ShowWorkbench,
      async ({ workspace }) => ({
        surfaceId: await workspace
          .require(Views)
          .open({ id: WORKBENCH_VIEW, type: WORKBENCH_TYPE }),
      }),
      "Show the workbench",
    ),
    command(
      ShowSettings,
      async ({ workspace }) => ({
        surfaceId: await workspace.require(Views).open({ id: SETTINGS_VIEW, type: SETTINGS_TYPE }),
      }),
      "Settings",
    ),
    command(
      SetSetting,
      async ({ workspace, caller }, { key, value, scope = "workspace" }) => {
        if (!/^[^/]+\/[^/]+$/.test(key)) throw new Error(`Not a setting key: ${key}`);
        if (scope !== "workspace" && scope !== "user") throw new Error(`No scope ${scope}`);
        // the user scope writes the owner's profile: authorized against the caller's token
        await workspace.require(Settings).set(key, value, scope, { caller });
        // Any open view may read it (the explorer's hidden files, the default editor): all reload.
        const views = workspace.require(Views);
        for (const id of await views.list()) void views.reload(id);
        return { key };
      },
      "Set a setting",
    ),
    command(
      Notify,
      async ({ workspace }, { level = "info", message }) => {
        workspace.require(Workbench).notify(level, message);
        return { ok: true as const };
      },
      "Notify",
    ),
    command(
      ToggleTheme,
      async ({ workspace, runtime }) => {
        const theme =
          (await workspace.require(Settings).get(THEME_SETTING)) === "dark" ? "light" : "dark";
        await runtime.run(SetSetting, { key: THEME_SETTING, value: theme, scope: "user" });
        return { theme };
      },
      "Toggle dark mode",
    ),
    settingsGroup({
      id: "appearance",
      title: "Appearance",
      description: "How the workbench looks and speaks",
      order: 5,
    }),
    setting<typeof defaults>({
      key: "theme",
      group: "appearance",
      title: "Theme",
      type: "choice",
      choices: [
        { value: "light", label: "Light" },
        { value: "dark", label: "Dark" },
      ],
    }),
    command(
      SetLanguage,
      async ({ workspace, runtime }, { locale, scope = "user" }) => {
        const l10n = workspace.require(L10n);
        let chosen = locale;
        if (chosen === undefined) {
          const current = await l10n.locale();
          const t = await l10n.translator(WORKBENCH);
          const { choice } = await workspace.require(Workbench).ask({
            title: t("language.title", "Display Language"),
            message: t(
              "language.message",
              "Menus, views and dialogs follow at once. Now: {current}.",
              { current: l10n.languageName(current) },
            ),
            choices: [
              ...l10n.locales().map((tag) => ({
                id: tag,
                label: l10n.languageName(tag),
                variant: tag === current ? ("primary" as const) : undefined,
              })),
              { id: "cancel", label: t("language.cancel", "Cancel") },
            ],
          });
          if (choice === "cancel") return { locale: current };
          chosen = choice;
        }
        const tag = l10n.canonical(chosen);
        if (!tag) throw new Error(`Not a language tag: ${chosen}`);
        await runtime.run(SetSetting, { key: LOCALE_SETTING, value: tag, scope });
        return { locale: tag };
      },
      "Set the display language",
    ),
    menu(SetLanguage, {
      menu: "view",
      title: "Display Language…",
      group: "9",
      icon: "asset:language.svg",
    }),
    menu(ToggleTheme, { menu: "view", title: "Toggle Dark Mode", group: "8" }),
    menu(ShowSettings, { menu: "view", title: "Settings", group: "9", key: "Ctrl+," }),
  ],
});
