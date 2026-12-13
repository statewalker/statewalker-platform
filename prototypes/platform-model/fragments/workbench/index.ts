// PROTOTYPE fragment: workbench. The chrome apps/files gets from system.workbench and
// system.settings: menus (the menu bar, context menus, keys), dialogs and notifications for
// commands (the `Workbench` adapter), and the settings dialog. Everything is a view object
// (views.ts), so every connection sees the same dialog and may answer it; the page draws them.

import { command, defineFragment, menu, provide } from "../../src/model/fragment.ts";
import { Settings, Views } from "../../src/model/runtime-api.ts";
import {
  Notify,
  SETTINGS_VIEW,
  SetSetting,
  ShowSettings,
  ShowWorkbench,
  WORKBENCH,
  WORKBENCH_VIEW,
  Workbench,
} from "./api.ts";
import { WORKBENCH_TYPE, WorkbenchState } from "./state.ts";
import { SETTINGS_TYPE, views } from "./views.ts";

export default defineFragment({
  id: WORKBENCH,
  version: "1.0.0",
  title: "Workbench",
  requires: [Views, Settings],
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
      async ({ workspace }, { key, value, scope = "workspace" }) => {
        if (!/^[^/]+\/[^/]+$/.test(key)) throw new Error(`Not a setting key: ${key}`);
        if (scope !== "workspace" && scope !== "user") throw new Error(`No scope ${scope}`);
        await workspace.require(Settings).set(key, value, scope);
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
    menu(ShowSettings, { menu: "view", title: "Settings", group: "9", key: "Ctrl+," }),
  ],
});
