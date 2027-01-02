// The workbench fragment, in the fragment declaration API (ADR fragment-declaration-api): the
// chrome every application gets: menus (the menu bar, context menus, keys), dialogs and
// notifications for commands (the `Workbench` adapter), and the settings dialog. Everything is a
// view object (views.ts), so every connection sees the same dialog and may answer it; the page
// draws them. Each command is one declaration (its handler, title and menu items); its views
// reload on the typed changes the `Workbench` adapter announces.

import {
  type Ctx,
  command,
  defineFragment,
  fail,
  provide,
  Settings,
  setting,
  settingsGroup,
  Views,
} from "@statewalker/core.sdk";
import { L10n, LOCALE_SETTING } from "@statewalker/system.l10n/api";
import {
  APPEARANCE_VIEW,
  BROWSER_DATA_VIEW,
  ChoosePerspective,
  KeepViewState,
  MoveApplication,
  NOTICES_GROUP,
  Notify,
  OpenViewStates,
  OUTLINE_TYPE,
  outlineView,
  PageTabs,
  PEOPLE_VIEW,
  PLACE_VIEW,
  PROPERTIES_TYPE,
  propertiesView,
  SETTINGS_VIEW,
  SetLanguage,
  SetSetting,
  ShowOutline,
  ShowProperties,
  ShowSettings,
  ShowWorkbench,
  THEME_SETTING,
  ToggleTheme,
  USE_VIEW,
  ID as WORKBENCH,
  WORKBENCH_VIEW,
  Workbench,
  YOU_VIEW,
} from "./api.js";
import { findCommand } from "./find.js";
import { chooseLook, LOOKS_SETTING, lookPart, ownLook, sharedLook } from "./look.js";
import { menuGroups } from "./menus.js";
import { ownPerspectives } from "./own-perspectives.js";
import {
  choosePerspective,
  OWN_PERSPECTIVES_SETTING,
  PERSPECTIVES_SETTING,
} from "./perspective.js";
import { WORKBENCH_TYPE, WorkbenchState } from "./state.js";
import {
  APPEARANCE_TYPE,
  BROWSER_DATA_TYPE,
  PEOPLE_TYPE,
  PLACE_TYPE,
  SETTINGS_TYPE,
  USE_TYPE,
  views,
  YOU_TYPE,
} from "./views.js";

/** The user a command runs as (none: the runtime's own). */
const callerOf = (ctx: Ctx) =>
  ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }).user : undefined;

const defaults = { theme: "light", style: "", accent: "", "menu-bar": true };

export default defineFragment({
  id: WORKBENCH,
  title: "Workbench",
  settings: defaults,
  // the badge on View > Appearance > Display Language… ("EN"); each sidecar gives its own ("FR", "DE", "RU")
  assets: ["language.svg"],
  requires: [Views, Settings, L10n],
  contributes: [
    provide(Workbench, { level: "workspace", create: (ws) => new WorkbenchState(ws) }),
    ...menuGroups(),
    ...views(),
    command(ShowWorkbench, async (ctx) => ({
      surfaceId: await ctx.get(Views).open({ id: WORKBENCH_VIEW, type: WORKBENCH_TYPE }),
    })),
    command(PageTabs, async (ctx, { page, open, leaving }) => {
      const user = ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }).user : undefined;
      return await (ctx.workspace.require(Workbench) as WorkbenchState).pageTabs(
        page,
        open,
        ctx.runtime,
        user,
        leaving,
      );
    }),
    command(KeepViewState, async (ctx, { view, state, page }) => ({
      kept: !!(await ctx
        .get(Views)
        .keepState?.(view, state, { caller: ctx.caller, ...(page ? { page } : {}) })),
    })),
    command(OpenViewStates, async (ctx) => ({
      opened: (await ctx.get(Views).openStates?.({ caller: ctx.caller })) ?? [],
    })),
    // the runtime's `Settings` reloads every open view once it is set: any of them may read it
    // (the explorer's hidden files, the default editor)
    command(SetSetting, async (ctx, { key, value, scope = "workspace" }) => {
      // what each member chose is theirs alone to change
      if ([LOOKS_SETTING, PERSPECTIVES_SETTING, OWN_PERSPECTIVES_SETTING].includes(key))
        throw new Error(`No setting "${key}"`);
      if (scope === "user" && lookPart(key)) {
        await chooseLook(ctx, callerOf(ctx), key, value);
        return { key };
      }
      // the user scope writes the owner's profile: authorized against the caller's token
      await ctx.get(Settings).set(key, value, scope, { caller: ctx.caller });
      return { key };
    }),
    command(Notify, async (ctx, { level = "info", message }) => {
      // theirs alone: what one member's page or agent has to say is no news for the others
      const user = ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }).user : undefined;
      ctx.get(Workbench).notify(level, message, user ? { user } : {});
      return { ok: true as const };
    }),
    findCommand(),
    settingsGroup({
      id: NOTICES_GROUP,
      title: "Notifications",
      icon: "bell",
      section: "options",
      description: "What shows as it happens, and what the bell only lists",
      order: 8,
    }),
    command(
      ToggleTheme,
      async (ctx, { shown }) => {
        const user = callerOf(ctx);
        const now = (await ownLook(ctx, user)).theme ?? (await sharedLook(ctx)).theme;
        const dark = (now === "system" ? shown : now) === "dark";
        const theme = dark ? ("light" as const) : ("dark" as const);
        await chooseLook(ctx, user, THEME_SETTING, theme);
        return { theme };
      },
      { menu: { menu: "view", title: "Toggle Dark Mode", group: "appearance", icon: "sun-moon" } },
    ),
    command(ChoosePerspective, async (ctx, { perspective }) => {
      await choosePerspective(ctx, callerOf(ctx), perspective);
      return { perspective };
    }),
    ...ownPerspectives(),
    settingsGroup({
      id: "appearance",
      title: "Appearance",
      icon: "palette",
      section: "options",
      description: "How the workbench looks and speaks",
      order: 5,
      view: { id: APPEARANCE_VIEW, type: APPEARANCE_TYPE },
    }),
    setting<typeof defaults>({
      key: "theme",
      group: "appearance",
      title: "Theme",
      type: "choice",
      // each person's, on every device of theirs, as the toggle sets it
      scope: "user",
      choices: [
        { value: "light", label: "Light" },
        { value: "dark", label: "Dark" },
        { value: "system", label: "As the system" },
      ],
    }),
    setting<typeof defaults>({
      key: "menu-bar",
      group: "appearance",
      title: "Show the menu bar",
      description: "When off, one button opens the same menus",
      type: "boolean",
    }),
    settingsGroup({
      id: "you",
      title: "You",
      description: "Who you are on this server, for everyone you work with",
      order: 80,
      view: { id: YOU_VIEW, type: YOU_TYPE },
    }),
    settingsGroup({
      id: "use",
      title: "Storage and use",
      icon: "gauge",
      description: "What your applications hold on this server, and what they used",
      order: 81,
      view: { id: USE_VIEW, type: USE_TYPE },
    }),
    settingsGroup({
      id: "people",
      title: "People",
      icon: "users",
      description: "Who has a name on this server, and inviting others",
      order: 82,
      view: { id: PEOPLE_VIEW, type: PEOPLE_TYPE },
    }),
    settingsGroup({
      id: "place",
      title: "Where it runs",
      icon: "server",
      section: "options",
      description: "In this browser, or on a server where it goes on without it",
      order: 85,
      view: { id: PLACE_VIEW, type: PLACE_TYPE },
    }),
    // last: it is about this browser, not a preference
    settingsGroup({
      id: "browser-data",
      title: "Data kept in this browser",
      icon: "database",
      section: "options",
      description:
        "Everything opened from this address shares this space. Data on a server or in your own folders is not counted.",
      order: 90,
      view: { id: BROWSER_DATA_VIEW, type: BROWSER_DATA_TYPE },
    }),
    command(
      SetLanguage,
      async (ctx, { locale, scope = "user" }) => {
        const l10n = ctx.get(L10n);
        let chosen = locale;
        if (chosen === undefined) {
          const current = await l10n.locale();
          const { choice } = await ctx
            .get(Workbench)
            .ask({
              title: await ctx.t("language.title", "Display Language"),
              message: await ctx.t(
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
                { id: "cancel", label: await ctx.t("language.cancel", "Cancel") },
              ],
            })
            // no page to ask on (an agent, the JSON API): it gives the locale instead
            .catch(() => fail(SetLanguage, "no-page", {}));
          if (choice === "cancel") return { locale: current };
          chosen = choice;
        }
        const tag = l10n.canonical(chosen);
        if (!tag) fail(SetLanguage, "not-a-language", { locale: chosen });
        await ctx.runtime.run(SetSetting, { key: LOCALE_SETTING, value: tag, scope });
        return { locale: tag };
      },
      {
        menu: {
          menu: "view",
          title: "Display Language…",
          group: "appearance",
          icon: "asset:language.svg",
        },
      },
    ),
    command(
      ShowOutline,
      async (ctx) => {
        const user = ctx.caller ? (ctx.runtime.principal({ caller: ctx.caller }).user ?? "") : "";
        return {
          surfaceId: await ctx
            .get(Views)
            .open({ id: outlineView(user), type: OUTLINE_TYPE, params: user ? { user } : {} }),
        };
      },
      { menu: { menu: "view", order: 2, icon: "list-tree" } },
    ),
    command(
      ShowProperties,
      async (ctx) => {
        const user = ctx.caller ? (ctx.runtime.principal({ caller: ctx.caller }).user ?? "") : "";
        return {
          surfaceId: await ctx.get(Views).open({
            id: propertiesView(user),
            type: PROPERTIES_TYPE,
            params: user ? { user } : {},
          }),
        };
      },
      { menu: { menu: "view", order: 3, icon: "sliders-horizontal" } },
    ),
    command(
      ShowSettings,
      async (ctx, { group }) => {
        const user = ctx.caller ? ctx.runtime.principal().user : undefined;
        const state = ctx.workspace.require(Workbench) as WorkbenchState;
        // closed as any view is: no page shows it any more
        if (!(await ctx.get(Views).list()).includes(SETTINGS_VIEW)) state.closeSettings(undefined);
        state.openSettings(ctx.page, user, group);
        const surfaceId = await ctx.get(Views).open({ id: SETTINGS_VIEW, type: SETTINGS_TYPE });
        // open already on another page: this one is added to it
        await ctx.get(Views).reload(surfaceId);
        return { surfaceId };
      },
      { menu: { menu: "file", group: "settings", key: "Ctrl+,", icon: "settings" } },
    ),
    command(MoveApplication, (ctx) => ctx.runtime.run(ShowSettings, { group: "place" }), {
      menu: { menu: "file", group: "settings" },
    }),
  ],
});
