// The workbench's two view objects:
//
//   workbench (one per workspace)  data: menus (the menu bar's menus and every other menu, for
//            the views whose context menus name them), the dialog on show, notifications.
//            actions: run {command, args}  runs a command WITHOUT waiting for it (a command may
//                                          ask a dialog, answered by this object's own action);
//                                          its failure becomes an error notification
//                     answer {id, choice, values}, dismiss {id}
//            The page draws it as the menu bar, a modal dialog and toasts (one app component,
//            `Workbench`, web/components.tsx), not as a panel.
//   settings  data: categories (each fragment's settings with a schema, their values and where
//            each value came from), pages (items of the menu "settings": a fragment's own page,
//            the S3 storages say). actions: set {key, value}, run {command}.
//
// Source: statewalker-platform system.workbench (menus, the menu bar, dialogs, notifications) and
// system.settings (categories, the settings page), as apps/files uses them.

import { column, text } from "../../src/a2ui/messages.ts";
import { viewType } from "../../src/model/fragment.ts";
import { Settings } from "../../src/model/runtime-api.ts";
import { commandToken } from "../../src/model/tokens.ts";
import type { Workspace } from "../../src/model/workspace.ts";
import { SetSetting, Workbench } from "./api.ts";
import { WORKBENCH_TYPE, type WorkbenchState } from "./state.ts";

export const SETTINGS_TYPE = "workbench/settings";

/** The menu bar's menus, in this order; other menus without a "/" follow. */
const BAR: Record<string, string> = { file: "File", edit: "Edit", view: "View", help: "Help" };

const stateOf = (workspace: Workspace) => workspace.require(Workbench) as WorkbenchState;

const message = (e: unknown) => String((e as Error)?.message ?? e);

export const views = () => [
  viewType({
    type: WORKBENCH_TYPE,
    data: ["menus", "dialog", "notifications"],
    async load(object, { workspace }) {
      const items = workspace.registry.menus();
      const names = [...new Set(items.map((m) => m.menu))];
      const bar = [
        ...Object.keys(BAR),
        ...names.filter((n) => !(n in BAR) && !n.includes("/") && n !== "settings"),
      ];
      object.data.menus = {
        bar: bar
          .map((id) => ({
            id,
            title: BAR[id] ?? id[0]?.toUpperCase() + id.slice(1),
            items: items
              .filter((m) => m.menu === id)
              .sort((a, b) => (a.group ?? "").localeCompare(b.group ?? "")),
          }))
          .filter((m) => m.items.length),
        context: items.filter((m) => m.menu.includes("/")),
      };
      const state = stateOf(workspace);
      object.data.dialog = state.current();
      object.data.notifications = state.notifications;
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
      async answer({ input, scope }) {
        stateOf(scope.workspace).answer(String(input.id), {
          choice: String(input.choice ?? "cancel"),
          values: (input.values ?? {}) as Record<string, string | boolean>,
        });
      },
      async dismiss({ input, scope }) {
        stateOf(scope.workspace).dismiss(String(input.id));
      },
    },
  }),

  viewType({
    type: SETTINGS_TYPE,
    data: ["categories", "pages"],
    async load(object, { workspace, runtime }) {
      const settings = workspace.require(Settings);
      object.data.categories = await Promise.all(
        runtime.settingsSchema().map(async (c) => ({
          ...c,
          settings: await Promise.all(
            c.settings.map(async (s) => {
              const key = `${c.fragment}/${s.key}`;
              const { value, from } = await settings.resolve(key);
              return { ...s, key, value: value ?? null, from };
            }),
          ),
        })),
      );
      object.data.pages = workspace.registry.menus("settings");
    },
    // A setting set elsewhere (a command, an agent) shows here at the next reload.
    components: () => [
      column("root", ["title", "form"]),
      text("title", "Settings", "h3"),
      { id: "form", component: "SettingsForm" },
    ],
    actions: {
      async set({ input, scope }) {
        await scope.runtime.run(SetSetting, { key: String(input.key), value: input.value });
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
