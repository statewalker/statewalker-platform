// The workbench fragment's public contract: dialogs and notifications for other fragments'
// commands (the `Workbench` adapter), and its commands. Menus are not here: a fragment adds its
// items with `menu()` (src/model/fragment.ts), the workbench shows them.

import { adapterToken, commandToken } from "../../src/model/tokens.ts";

export const WORKBENCH = "org.example.workbench";

/** The workbench's view object: menus, the current dialog, notifications. One per workspace. */
export const WORKBENCH_VIEW = "workbench";
/** The settings page's view object. */
export const SETTINGS_VIEW = "settings";

export interface DialogInput {
  name: string;
  label: string;
  value?: string | boolean;
  /** text by default; password is never shown back; checkbox gives a boolean. */
  type?: "text" | "password" | "checkbox";
  placeholder?: string;
}

export interface DialogChoice {
  id: string;
  label: string;
  /** primary: the default (Enter); destructive: red. */
  variant?: "primary" | "default" | "destructive";
}

export interface DialogSpec {
  title: string;
  message?: string;
  inputs?: DialogInput[];
  /** OK (primary) and Cancel when absent. */
  choices?: DialogChoice[];
}

/** What the dialog's answerer chose: "cancel" when it was dismissed. */
export interface DialogAnswer {
  choice: string;
  values: Record<string, string | boolean>;
}

export type Level = "info" | "success" | "warning" | "error";

export interface WorkbenchApi {
  /** Shows a dialog to every connection; the first answer wins. Dialogs queue. */
  ask(dialog: DialogSpec): Promise<DialogAnswer>;
  /** A notification every connection shows (the last 20 are kept). */
  notify(level: Level, message: string): void;
}

export const Workbench = adapterToken<WorkbenchApi>("workbench/api");

type Shown = { surfaceId: string };

/** Publishes the workbench (menus, dialogs, notifications) or finds it open. */
export const ShowWorkbench = commandToken<Record<string, never>, Shown>("workbench/show");
/** Publishes the settings page. */
export const ShowSettings = commandToken<Record<string, never>, Shown>("workbench/settings");
/** Sets a setting for this workspace: `key` is "<fragment-id>/<key>". */
export const SetSetting = commandToken<{ key: string; value: unknown }, { key: string }>(
  "workbench/set-setting",
);
/** A notification, from anyone (an agent, say). */
export const Notify = commandToken<{ level?: Level; message: string }, { ok: true }>(
  "workbench/notify",
);
