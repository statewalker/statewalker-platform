// The workbench fragment's public contract, in the fragment declaration API (ADR
// fragment-declaration-api): dialogs and notifications for other fragments' commands (the
// `Workbench` adapter), its commands with their title, input, output and errors (written in
// Valibot, plain JSON Schema at run time), and the typed changes that reload its views. Menus are
// not here: a fragment adds its items with its commands (`command(Token, run, { menu })`,
// `@statewalker/core.kernel`), the workbench shows them.

import { adapterToken, changeToken, commandToken } from "@statewalker/core.kernel";
import { toStandardJsonSchema as json } from "@valibot/to-json-schema";
import * as v from "valibot";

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

/** A notification's level. */
export const LEVELS = ["info", "success", "warning", "error"] as const;
export type Level = (typeof LEVELS)[number];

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

/** The longest notification a caller sends, in characters. */
export const MAX_MESSAGE = 2000;
/** The longest language tag, in characters (BCP 47's longest useful tags are shorter). */
export const MAX_LOCALE = 35;

const Shown = v.object({ surfaceId: v.pipe(v.string(), v.description("The view's id")) });
const Scope = v.picklist(["user", "workspace"]);

/** Publishes the workbench (menus, dialogs, notifications) or finds it open. */
export const ShowWorkbench = commandToken(`${ID}/show`, {
  title: "Show the workbench",
  input: json(v.strictObject({})),
  output: json(Shown),
});
/** Opens the settings dialog (the settings every fragment registered, by group). */
export const ShowSettings = commandToken(`${ID}/settings`, {
  title: "Settings",
  input: json(v.strictObject({})),
  output: json(Shown),
});
/**
 * Sets a setting: `key` is "<fragment-id>/<key>"; `scope` "workspace" (this runtime, the default)
 * or "user" (the profile, every runtime of the user's). A `value` of null resets it there. Every
 * open view reloads (the runtime's `Settings`): any of them may read it.
 */
export const SetSetting = commandToken(`${ID}/set-setting`, {
  title: "Set a setting",
  input: json(
    v.strictObject({
      key: v.pipe(
        v.string(),
        v.regex(/^[^/]+\/[^/]+$/),
        v.description('The setting, "<fragment id>/<key>"'),
      ),
      value: v.pipe(v.unknown(), v.description("Its value; null resets it in the scope")),
      scope: v.optional(
        v.pipe(
          Scope,
          v.description('"workspace" (this runtime, the default) or "user" (the profile)'),
        ),
      ),
    }),
  ),
  output: json(v.object({ key: v.string() })),
});
/** Sets the interface language (the User scope unless told), or asks it in a dialog. */
export const SetLanguage = commandToken(`${ID}/set-language`, {
  title: "Set the display language",
  input: json(
    v.strictObject({
      locale: v.optional(
        v.pipe(
          v.string(),
          v.maxLength(MAX_LOCALE),
          v.description('A BCP 47 language tag ("fr", "pt-BR"); asked in a dialog when absent'),
        ),
      ),
      scope: v.optional(
        v.pipe(Scope, v.description('"user" (the profile, the default) or "workspace"')),
      ),
    }),
  ),
  output: json(v.object({ locale: v.pipe(v.string(), v.description("The language set")) })),
  errors: {
    "not-a-language": json(
      v.pipe(v.object({ locale: v.string() }), v.description('Not a language tag: "{locale}"')),
    ),
    "no-page": json(
      v.pipe(
        v.object({}),
        v.description("No page is open to ask the language on: give the locale"),
      ),
    ),
  },
});
/** Switches the theme between light and dark, for the user (the User scope). */
export const ToggleTheme = commandToken(`${ID}/toggle-theme`, {
  title: "Toggle dark mode",
  input: json(v.strictObject({})),
  output: json(v.object({ theme: v.picklist(["light", "dark"]) })),
});
/** A notification, from anyone (an agent, say). No actions here: a button runs a command as
 * whoever clicks it, so only a fragment's own code (the `Workbench` adapter) adds them, never a
 * caller of this command (an agent). */
export const Notify = commandToken(`${ID}/notify`, {
  title: "Notify",
  input: json(
    v.strictObject({
      level: v.optional(v.pipe(v.picklist(LEVELS), v.description("How it shows: info by default"))),
      message: v.pipe(
        v.string(),
        v.regex(/\S/),
        v.maxLength(MAX_MESSAGE),
        v.description(`What it says (1 to ${MAX_MESSAGE} characters)`),
      ),
    }),
  ),
  output: json(v.object({ ok: v.literal(true) })),
});

/** The workbench view object changed (a notification, a dialog, a focus): it reloads. */
export const WorkbenchChanged = changeToken<Record<string, never>>(`${ID}/workbench-changed`);
/** A member's dialogs or notifications changed: the members' dialogs views reload. */
export const DialogsChanged = changeToken<{ user: string }>(`${ID}/dialogs-changed`);
