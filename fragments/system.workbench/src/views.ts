// The workbench's two view objects:
//
//   workbench (one per workspace)  data: menus (the menu bar's menus, the status bar's and the
//            activity bar's items, and every other menu, for the views whose context menus name
//            them), the dialog on show, notifications, focus
//            (the view last brought to the front: { id, n }, n counting requests), and
//            the user's preferences the page applies: locale, texts (the page's own, in it),
//            theme. Every title is in the interface language (fragments/l10n).
//            actions: run {command, args}  runs a command WITHOUT waiting for it (a command may
//                                          ask a dialog, answered by this object's own action);
//                                          its failure becomes an error notification
//                     answer {id, choice, values}, dismiss {id}
//            The page draws it as the menu bar, a modal dialog and toasts (one app component,
//            `Workbench`, core.workbench.view-shadcn/src/components.tsx), not as a panel. Its
//            dialog is one anyone connected answers: a dialog `answeredBy` a member shows in
//   dialogs (one per member, `params.user`: served to that member alone, #328)  data: dialog (the
//            oldest waiting for them), notifications (their own, #415); actions: answer {id,
//            choice, values}, run {command, args}, dismiss {id}. The page draws it as a modal
//            (`WorkbenchDialog`) and toasts, not as a panel.
//   settings (open while the settings dialog shows)  data: groups (the settings groups as a tree,
//            parents first, each with its parent), settings (every registered setting: its group,
//            schema, value, where the value came from, and its value in each scope), pages (items
//            of the menu "settings": a fragment's own page, the S3 storages say).
//            actions: set {key, value, scope} (null resets), run {command}; close (every view's)
//            closes the dialog. The page draws it as a modal, not a panel (SettingsDialog).
//
// Source: statewalker-platform system.workbench (menus, the menu bar, dialogs, notifications) and
// system.settings (categories, the settings page), as apps/files uses them; the settings dialog
// after Theia's preferences view (groups as a tree, search, User and Workspace scopes, reset).

import type { Workspace } from "@statewalker/core.kernel";
import { commandToken, Settings, Views, viewType } from "@statewalker/core.kernel";
import type { ActionContext } from "@statewalker/core.kernel/views";
import { L10n, type Translate } from "@statewalker/system.l10n/api";
import {
  ACTIVITYBAR,
  SetSetting,
  STATUSBAR,
  THEME_SETTING,
  ID as WORKBENCH,
  Workbench,
} from "./api.js";
import { DIALOGS_TYPE, WORKBENCH_TYPE, type WorkbenchState } from "./state.js";

export const SETTINGS_TYPE = `${WORKBENCH}/settings`;

/** The menu bar's menus, in this order; other menus without a "/" follow. */
const BAR: Record<string, string> = { file: "File", edit: "Edit", view: "View", help: "Help" };

/** The `page.*` keys of the workbench's bundles: the page's texts. */
const pageKeys = (workspace: Workspace) =>
  workspace.registry
    .bundles()
    .filter((b) => b.namespace === WORKBENCH)
    .flatMap((b) => Object.keys(b.messages).filter((k) => k.startsWith("page.")));

const stateOf = (workspace: Workspace) => workspace.require(Workbench) as WorkbenchState;

const message = (e: unknown) => String((e as Error)?.message ?? e);

/** The member a view is for (`params.user`), or undefined. */
const memberOf = (object: { params: Record<string, unknown> }) =>
  typeof object.params.user === "string" && object.params.user ? object.params.user : undefined;

/** Answers a dialog as the action's caller (none: the runtime's own). */
async function answer({ input, scope }: ActionContext) {
  const by = scope.caller ? scope.runtime.principal({ caller: scope.caller }).user : undefined;
  stateOf(scope.workspace).answer(
    String(input.id),
    {
      choice: String(input.choice ?? "cancel"),
      values: (input.values ?? {}) as Record<string, string | boolean>,
    },
    by,
  );
}

export const views = () => [
  viewType({
    type: WORKBENCH_TYPE,
    data: ["menus", "dialog", "notifications", "focus", "locale", "texts", "theme"],
    async load(object, { workspace }) {
      const l10n = workspace.require(L10n);
      const t = await l10n.translator(WORKBENCH);
      const items = await l10n.menus(workspace.registry.menus());
      const names = [...new Set(items.map((m) => m.menu))];
      const bar = [
        ...Object.keys(BAR),
        ...names.filter((n) => !(n in BAR) && !n.includes("/") && n !== "settings"),
      ];
      object.data.menus = {
        bar: bar
          .map((id) => ({
            id,
            title: t(`menus.${id}.title`, BAR[id] ?? id[0]?.toUpperCase() + id.slice(1)),
            items: items
              .filter((m) => m.menu === id)
              .sort((a, b) => (a.group ?? "").localeCompare(b.group ?? "")),
          }))
          .filter((m) => m.items.length),
        context: items.filter(
          (m) => m.menu.includes("/") && m.menu !== STATUSBAR && m.menu !== ACTIVITYBAR,
        ),
        status: items.filter((m) => m.menu === STATUSBAR).map((m) => ({ align: "start", ...m })),
        activity: items.filter((m) => m.menu === ACTIVITYBAR),
      };
      const state = stateOf(workspace);
      object.data.dialog = state.current();
      object.data.notifications = state.notifications;
      object.data.focus = state.focused;
      // the page's own texts in the interface language: every `page.*` key a bundle covers (the
      // page keeps the English inline), and the user's theme
      object.data.locale = t.locale;
      object.data.texts = Object.fromEntries(
        [...new Set(pageKeys(workspace))].flatMap((key) => {
          const text = t(key, "");
          return text ? [[key, text]] : [];
        }),
      );
      object.data.theme = (await workspace.require(Settings).get(THEME_SETTING)) ?? "light";
    },
    components: () => [{ id: "root", component: "Workbench" }],
    actions: {
      async run({ input, scope }) {
        const command = String(input.command);
        const state = stateOf(scope.workspace);
        void scope.runtime
          .run(commandToken<object, unknown>(command), (input.args ?? {}) as object)
          .catch((e) => state.notify("error", message(e)));
      },
      answer,
      async dismiss({ input, scope }) {
        stateOf(scope.workspace).dismiss(String(input.id));
      },
      /** The page shows this view in front (`{ id }`). */
      async activate({ input, scope }) {
        if (input.id) stateOf(scope.workspace).activate(String(input.id));
      },
    },
  }),

  viewType({
    type: DIALOGS_TYPE,
    data: ["dialog", "notifications"],
    async load(object, { workspace }) {
      const user = object.params.user;
      const state = stateOf(workspace);
      const member = typeof user === "string" && user ? user : undefined;
      object.data.dialog = member ? state.current(member) : null;
      object.data.notifications = member ? state.notificationsOf(member) : [];
    },
    components: () => [{ id: "root", component: "WorkbenchDialog" }],
    actions: {
      answer,
      // a notification's button: its command, run as whoever clicks it (the member); its
      // failure is theirs alone
      async run({ input, scope, object }) {
        const state = stateOf(scope.workspace);
        void scope.runtime
          .run(commandToken<object, unknown>(String(input.command)), (input.args ?? {}) as object)
          .catch((e) => state.notify("error", message(e), { user: memberOf(object) }));
      },
      async dismiss({ input, scope, object }) {
        const user = object.params.user;
        if (typeof user === "string" && user)
          stateOf(scope.workspace).dismiss(String(input.id), user);
      },
    },
  }),

  viewType({
    type: SETTINGS_TYPE,
    data: ["groups", "settings", "pages"],
    async load(object, { workspace }) {
      const settings = workspace.require(Settings);
      const l10n = workspace.require(L10n);
      const { groups, settings: specs } = workspace.registry.settings();
      // each group and setting in its contributor's texts
      const texts = new Map<string, Translate>();
      const tOf = async (source = WORKBENCH) => {
        const t = texts.get(source) ?? (await l10n.translator(source));
        texts.set(source, t);
        return t;
      };
      object.data.groups = await Promise.all(
        groups.map(async (g) => {
          const t = await tOf(g.source);
          const key = `settingsGroups.${g.id}`;
          return {
            ...g,
            title: t(`${key}.title`, g.title),
            ...(g.description ? { description: t(`${key}.description`, g.description) } : {}),
          };
        }),
      );
      object.data.settings = await Promise.all(
        specs.map(async (spec) => {
          const { value, from } = await settings.resolve(spec.key);
          const scopes = await settings.inspect(spec.key);
          const t = await tOf(spec.source);
          const key = `settings.${spec.key.slice(spec.source.length + 1)}`;
          const choices =
            typeof spec.choices === "function" ? await spec.choices(workspace) : spec.choices;
          return {
            ...spec,
            title: t(`${key}.title`, spec.title),
            ...(spec.description ? { description: t(`${key}.description`, spec.description) } : {}),
            ...(choices
              ? {
                  choices: choices.map((c) => ({
                    ...c,
                    label: t(`${key}.choices.${c.value}`, c.label),
                  })),
                }
              : {}),
            value: value ?? null,
            from,
            default: scopes.default ?? null,
            user: scopes.user ?? null,
            workspace: scopes.workspace ?? null,
          };
        }),
      );
      object.data.pages = await l10n.menus(workspace.registry.menus("settings"));
      // the views groups show, open while the dialog is (not waited for: a view's load may read
      // the settings, and this load holds them)
      const views = workspace.require(Views);
      for (const g of groups) if (g.view) void views.open(g.view);
    },
    // A setting set elsewhere (a command, an agent) shows here at the next reload.
    components: () => [{ id: "root", component: "SettingsDialog" }],
    actions: {
      async set({ input, scope }) {
        await scope.runtime.run(SetSetting, {
          key: String(input.key),
          value: input.value ?? null,
          scope: input.scope === "user" ? "user" : "workspace",
        });
      },
      async run({ input, scope }) {
        const state = stateOf(scope.workspace);
        void scope.runtime
          .run(commandToken<object, unknown>(String(input.command)), {})
          .catch((e) => state.notify("error", message(e)));
      },
    },
  }),
];
