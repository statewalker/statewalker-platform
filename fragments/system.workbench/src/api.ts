// The workbench fragment's public contract: dialogs and notifications for other fragments'
// commands (the `Workbench` adapter), and its commands. Menus are not here: a fragment adds its
// items with `menu()` (`@statewalker/core.kernel`), the workbench shows them.

import { adapterToken, commandToken } from "@statewalker/core.kernel";

export const ID = "system.workbench";
/** The page's theme, "light" or "dark": a setting, set in the User scope (the profile). */
export const THEME_SETTING = `${ID}/theme`;

/** The status bar at the page's foot: a fragment's `menu()` items there are buttons, at its
 * `align` end, shown while a surface of their `when` (if any) is in front. */
export const STATUSBAR = `${ID}/statusbar`;
/** The activity bar at the page's side: a fragment's `menu()` items there are icon buttons (a view
 * to show, say), named by their titles. */
export const ACTIVITYBAR = `${ID}/activitybar`;

/** The workbench's view object: menus, the current dialog, notifications. One per workspace. */
export const WORKBENCH_VIEW = "workbench";
/** A member's own workbench view: their dialogs (those `answeredBy` them) and their notifications
 * (those sent to them alone), one view object per member, its `params.user` that member, so the
 * runtime serves it to their connections alone (statewalker-platform#328, #415). */
export const DIALOGS_VIEW_PREFIX = "workbench-dialogs-";
export const dialogsView = (user: string) => `${DIALOGS_VIEW_PREFIX}${encodeURIComponent(user)}`;
/** The settings dialog's view object: open while the dialog shows. */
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
  /** The user who alone sees and answers it (an approval of a call that runs as them, an agent's
   * question in their turn): it shows in their own dialogs view (`dialogsView`), never on another
   * member's page. Anyone connected answers when absent (the workbench view). */
  answeredBy?: string;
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

/** A button on a notification: clicking it runs `command` with `args`, as a menu item does
 * (an Undo, say), and closes the notification. */
export interface NotificationAction {
  label: string;
  command: string;
  args?: Record<string, unknown>;
}

/** A member the workbench is sending a notification of their own (`notify` with a function):
 * their user, and whether they may see a URI, under every token their connections hold (the
 * narrowest wins: a page signed in with a narrowed token sees no more than it may). */
export interface Member {
  user: string;
  sees(uri: string): boolean;
}

/** A notification's text for one member, or undefined: nothing for them. */
export type MemberText = (member: Member) => string | undefined;

export interface NotifyOptions {
  actions?: NotificationAction[];
  /** Only this member: their own pages show it, nobody else's. */
  user?: string;
}

export interface WorkbenchApi {
  /** Shows a dialog to every connection; the first answer wins. Dialogs queue. */
  ask(dialog: DialogSpec): Promise<DialogAnswer>;
  /** A notification, with its buttons. A text: every connection shows it (the last 20 are
   * kept), a notice of the runtime's; with `user`, that member's own pages alone. A function:
   * per member, each member served now (or `user` alone) gets the text it gives them, on their
   * own pages alone, and nothing where it gives undefined: a notice about what some members may
   * not see (statewalker-platform#415). Each member keeps their last 20. */
  notify(level: Level, message: string | MemberText, options?: NotifyOptions): void;
  /** Brings a view to the front on every connection's page (an editor opened again). */
  focus(surfaceId: string): void;
  /** The view a page shows in front, as the page last reported it (its `activate` action). */
  readonly active: string | null;
  /** Called with each view a page brings to the front; returns what stops it. */
  onActive(listener: (surfaceId: string) => void): () => void;
}

export const Workbench = adapterToken<WorkbenchApi>(`${ID}/api`);

type Shown = { surfaceId: string };

/** Publishes the workbench (menus, dialogs, notifications) or finds it open. */
export const ShowWorkbench = commandToken<Record<string, never>, Shown>(`${ID}/show`);
/** Opens the settings dialog (the settings every fragment registered, by group). */
export const ShowSettings = commandToken<Record<string, never>, Shown>(`${ID}/settings`);
/**
 * Sets a setting: `key` is "<fragment-id>/<key>"; `scope` "workspace" (this runtime, the default)
 * or "user" (the profile, every runtime of the user's). A `value` of null resets it there.
 */
export const SetSetting = commandToken<
  { key: string; value: unknown; scope?: "user" | "workspace" },
  { key: string }
>(`${ID}/set-setting`);
/** Sets the interface language (the User scope unless told), or asks it in a dialog. */
export const SetLanguage = commandToken<
  { locale?: string; scope?: "user" | "workspace" },
  { locale: string }
>(`${ID}/set-language`);
/** Switches the theme between light and dark, for the user (the User scope). */
export const ToggleTheme = commandToken<Record<string, never>, { theme: string }>(
  `${ID}/toggle-theme`,
);
/** A notification, from anyone (an agent, say). */
/** No actions here: a button runs a command as whoever clicks it, so only a fragment's own code
 * (the `Workbench` adapter) adds them, never a caller of this command (an agent). */
export const Notify = commandToken<{ level?: Level; message: string }, { ok: true }>(
  `${ID}/notify`,
);
