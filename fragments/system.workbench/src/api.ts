// The workbench fragment's public contract, in the fragment declaration API (ADR
// fragment-declaration-api): dialogs and notifications for other fragments' commands (the
// `Workbench` adapter), its commands with their title, input, output and errors (written in
// Valibot, plain JSON Schema at run time), and the typed changes that reload its views. Menus are
// not here: a fragment adds its items with its commands (`command(Token, run, { menu })`,
// `@statewalker/core.sdk`), the workbench shows them.

import type { CommandToken } from "@statewalker/core.sdk";
import { declare, s } from "@statewalker/core.sdk/schema";

export const ID = "system.workbench";

/** What a command that asks about agents' calls alone (`agentMay`) may end with, besides. */
export const AGENT_ASKED = {
  "nobody-to-ask": s.object(
    {},
    { description: "A person must agree first, and nobody is there to ask: nothing was changed" },
  ),
  declined: s.object({}, { description: "The person said no: nothing was changed" }),
};
const { adapter, change, command, key } = declare(ID);
/** The page's theme, "light", "dark" or "system" (as the device's): a setting, set in the User scope.
 * There it is the caller's own: in the owner's profile, and for any other member in this workspace. */
export const THEME_SETTING = key("theme");
/** A named style and an accent colour (`#rrggbb`) of the person's own, where the application lets them
 * choose (`branding.personal`); "" is the application's. Set in the User scope, as the theme is. */
export const STYLE_SETTING = key("style");
export const ACCENT_SETTING = key("accent");
/** Whether the menu bar shows; hidden, one button opens its menus. */
export const MENU_BAR_SETTING = key("menu-bar");

/** The status bar at the page's foot: a fragment's `menu()` items there are buttons, at its
 * `align` end, shown while a surface of their `when` (if any) is in front. */
export const STATUSBAR = key("statusbar");
/** The activity bar at the page's side: a fragment's `menu()` items there are icon buttons (a view
 * to show, say), named by their titles. */
export const ACTIVITYBAR = key("activitybar");
/** What one starts with, at the top of the column of an assistant's page (`Application.frame`): a
 * fragment's `menu()` items there are rows with their names (New Chat). */
export const STARTBAR = key("start");

/** The workbench's view object: menus, the current dialog, notifications. One per workspace. */
export const WORKBENCH_VIEW = "workbench";
/** A member's own workbench view: their dialogs (those `answeredBy` them) and their notifications
 * (those sent to them alone), one view object per member, its `params.user` that member, so the
 * runtime serves it to their connections alone (statewalker-platform#328, #415). */
export const DIALOGS_VIEW_PREFIX = "workbench-dialogs-";
export const dialogsView = (user: string) => `${DIALOGS_VIEW_PREFIX}${encodeURIComponent(user)}`;
/** The settings dialog's view object: open while the dialog shows. */
export const SETTINGS_VIEW = "settings";
/** What the browser a page runs in keeps: a group of the settings dialog, filled by the page. */
export const BROWSER_DATA_VIEW = "browser-data";
/** Who the page's browser signs in as: a group of the settings dialog, filled by the page. */
export const YOU_VIEW = "you";
/** The people of the host, in the settings: who is here, and inviting others (its keepers). */
export const PEOPLE_VIEW = "people";
/** What the person's applications hold and used on the host: a group of the settings dialog, filled
 * by the page. */
export const USE_VIEW = "use";
/** Where the page's application runs, and the way elsewhere: a group of the settings dialog, filled
 * by the page. */
export const PLACE_VIEW = "place";
/** The person's own style and accent, which the page draws in the settings' Appearance. */
export const APPEARANCE_VIEW = "appearance";
/** The type of the Outline panel, for a view that opens as a tab beside it (`place: { beside }`). */
export const OUTLINE_TYPE = key("outline");
/** A member's Outline panel (`params.user`: served to that member alone), filled by the page: the
 * parts of the document they work in. */
export const OUTLINE_VIEW_PREFIX = "outline-";
export const outlineView = (user: string) => `${OUTLINE_VIEW_PREFIX}${encodeURIComponent(user)}`;
/** The type of the Properties panel. */
export const PROPERTIES_TYPE = key("properties");
/** A member's Properties panel, filled by the page as the Outline is: the values of what is
 * selected in the document they work in. */
export const PROPERTIES_VIEW_PREFIX = "properties-";
export const propertiesView = (user: string) =>
  `${PROPERTIES_VIEW_PREFIX}${encodeURIComponent(user)}`;

export interface DialogInput {
  name: string;
  label: string;
  value?: string | boolean;
  /** text by default; password is never shown back; checkbox gives a boolean; select one of
   * `options`; folder is a folder of the person's computer, picked in the page that answers, its
   * value the key that page keeps its handle under (a `page-local` storage's `handle`); multiline
   * is a text of several lines. */
  type?: "text" | "multiline" | "password" | "checkbox" | "select" | "folder";
  placeholder?: string;
  /** What of a text's `value` is selected as the dialog opens: "stem", a file's name without its
   * extension. */
  select?: "stem";
  /** A line under the field. */
  help?: string;
  /** The page asks for it before it takes the primary choice. */
  required?: boolean;
  /** The choices of a select. */
  options?: { value: string; label: string }[];
  /** A folder's: the text input its name is put in, while that one is empty. */
  names?: string;
}

export interface DialogChoice {
  id: string;
  label: string;
  /** What it means, in a line under the label, where the choices are a list (more than three). */
  help?: string;
  /** primary: the default (Enter); destructive: red. */
  variant?: "primary" | "default" | "destructive";
}

export interface DialogSpec {
  /** The user who alone sees and answers it (an approval of a call that runs as them, an agent's
   * question in their turn): it shows in their own dialogs view (`dialogsView`), never on another
   * member's page. When absent, the member whose page the asking call came from, else anyone
   * connected (the workbench view). */
  answeredBy?: string;
  /** It comes by itself, while the person may be typing something else (an agent asks): nothing in it
   * takes the keys, so that none answers it before it is read. */
  interrupts?: boolean;
  title: string;
  message?: string;
  /** What saying yes would change, line by line: a line that begins with "- " goes, one with "+ "
   * comes, any other says where. */
  changes?: string;
  /** What is wrong with the last answer, when a form is asked again. */
  problem?: string;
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

/** What a notification tells of a command that failed: its message, and the buttons its declared
 * error gives (`actions` in the error's data, such as the one that opens the settings that are
 * missing). */
export function noticeOf(e: unknown): { message: string; actions?: NotificationAction[] } {
  const message = String((e as Error)?.message ?? e);
  const given = (e as { data?: { actions?: unknown } } | null)?.data?.actions;
  const actions = (Array.isArray(given) ? given : []).filter(
    (a): a is NotificationAction =>
      typeof a?.label === "string" && typeof a.command === "string" && a.command !== "",
  );
  return actions.length ? { message, actions } : { message };
}

/** The settings group where a fragment declares how each kind of its notifications shows. */
export const NOTICES_GROUP = "notifications";
/** The choices of such a setting: a toast (and the bell's list), the bell's list alone, or
 * nothing. */
export const NOTICE_CHOICES = [
  { value: "toast", label: "Show and list" },
  { value: "bell", label: "List only" },
  { value: "off", label: "Off" },
] as const;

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
  /** The setting that says how this kind shows (its full key; `NOTICES_GROUP`, `NOTICE_CHOICES`).
   * A toast when absent. */
  setting?: string;
  /** What it is about, for its sender: it takes the place of an earlier one of the same key, and
   * `withdraw` takes it back. Namespace it with the fragment's id. */
  key?: string;
  /** The job it tells of ("… is being translated"): it is taken back when that job ends. */
  job?: string;
}

/** A member's page: `page` is what the page sends with each `run` action, and a call's
 * `ctx.page`; without it, every page of theirs. */
export interface FocusedPage {
  user: string;
  page?: string;
}

/** Whether a view is a file's editor or viewer. */
export const isEditor = (surfaceId: string) => surfaceId.startsWith("editor:");

/** An editor whose file was moved: `from` is closed, `to` is open in its place. `n` grows. */
export interface FileMoved {
  from: string;
  to: string;
  n: number;
}

export interface WorkbenchApi {
  /** Shows a dialog; the first answer wins. A call that came from a page asks on that page alone
   * while it is connected, any other on every connection of whoever may answer. Dialogs queue. */
  ask(dialog: DialogSpec): Promise<DialogAnswer>;
  /** A notification, with its buttons. A text: every connection shows it (the last 20 are
   * kept), a notice of the runtime's; with `user`, that member's own pages alone. A function:
   * per member, each member served now (or `user` alone) gets the text it gives them, on their
   * own pages alone, and nothing where it gives undefined: a notice about what some members may
   * not see (statewalker-platform#415). Each member keeps their last 20. */
  notify(level: Level, message: string | MemberText, options?: NotifyOptions): void;
  /** Takes back the notification of `key` (with `user`, that member's own): what it told of is over. */
  withdraw(key: string, user?: string): void;
  /** Brings a view to the front on every connection's page (an editor opened again); with `on`,
   * on that page of that member alone (every page of theirs without `page`), and no other member
   * is told the view's id. A file's editor opens there in a tab. */
  focus(surfaceId: string, on?: FocusedPage): void;
  /** The editor `from` was opened again as `to`, since its file moved: the tabs that show it follow.
   * Call it once `to` is open, and close `from` after. */
  moved(from: string, to: string): Promise<void>;
  /** After a command a page ran (`run`, with the page's `page`) for `user`: the view it opened or
   * found open, if its output names one (`surfaceId`), comes to the front on that page. */
  focusOutput(output: unknown, on: { user: string | undefined; page: unknown }): void;
  /** The view a page shows in front, as the page last reported it (its `activate` action). */
  readonly active: string | null;
  /** Called with each view a page brings to the front, and whose page it is (none: of no one);
   * returns what stops it. */
  onActive(listener: (surfaceId: string, user?: string) => void): () => void;
  /** The project `user` works in, by its folder's URI: that of the file they last brought to the
   * front, or the one they chose since (`workOn`). Undefined until then, and after a restart. The
   * views of a member that show one project follow it (`ProjectChosen`). */
  projectOf(user: string): string | undefined;
  /** `user` chose the project at `uri` in a view: their views that follow show it. */
  workOn(uri: string, user: string): void;
}

export const Workbench = adapter<WorkbenchApi>("api");

/** Something a person made that is no file, or a file by its name: found by what it is called or
 * says, and opened by a command. */
export interface FoundThing {
  title: string;
  /** What it is, in the reader's language ("Chat", "Todo"). */
  kind: string;
  icon?: string;
  /** What tells it from another of the same title: the passage that holds the words, a folder. */
  detail?: string;
  /** What opens it. */
  command: string;
  args?: Record<string, unknown>;
}

/** What a `Findable` looks with: it acts as who asks. */
export interface FindScope {
  run<A, R>(command: CommandToken<A, R>, args: A): Promise<R>;
  /** Who asks: what is theirs on the page (the file they chose); undefined for the runtime itself. */
  caller?: string;
  /** The texts of a fragment, by its id, in the reader's language. */
  texts(fragment: string): Promise<(key: string, english: string) => string>;
}

/** Tells the search and the list of Ctrl+P about what a fragment keeps that is no file. */
export interface FindableApi {
  /** What tells it from the others: "<fragment id>/<name>". */
  id: string;
  /** The things whose title or text holds `query`, the best first, at most `limit`. Answer only
   * what who asks may read: what a command of yours tells them (`scope.run`). */
  find(scope: FindScope, query: string, limit: number): Promise<readonly FoundThing[]>;
}

/** Provided by any number of fragments (`provide(Findable, …)`), on the workspace. */
export const Findable = adapter<FindableApi>("findable");

/** Tells what a call of one command would change, for the person who is asked to allow it: an
 * approval shows it instead of the call's arguments. A fragment provides one at the workspace level
 * for a command whose arguments say little by themselves. */
export interface CallPreviewApi {
  /** The command's id. */
  command: string;
  /** The changes, as a dialog's `changes`, read as whoever's call it is; undefined when there
   * is nothing to show. Throws what the call itself would fail with, and nobody is asked then. */
  changes(args: Record<string, unknown>, by: { caller?: string }): Promise<string | undefined>;
}
export const CallPreview = adapter<CallPreviewApi>("call-preview");

/** Ends a call of one command that an agent made, when its person stops the agent's turn. A fragment
 * provides one at the workspace level for a command that goes on for a while and does something the
 * person sees; without one, the call goes on to its end. */
export interface CallStopApi {
  /** The command's id. */
  command: string;
  /** Ends the calls of `user`'s agent with these arguments; none may run any more. */
  stop(args: Record<string, unknown>, by: { user: string }): void;
}
export const CallStop = adapter<CallStopApi>("call-stop");

/** A setting known only once the runtime runs, declared as `setting()` declares one. */
export interface ComputedSetting {
  /** Its key among the fragment's own (the full key is "<fragment-id>/<key>"; no "/" in it). */
  key: string;
  /** A settings group's id. */
  group: string;
  title: string;
  description?: string;
  type: "boolean" | "string" | "choice";
  /** A choice's values. */
  choices?: readonly { value: string; label: string }[];
  /** What it shows where no scope sets it. */
  default?: string | boolean;
}

/** Settings a fragment works out when the settings dialog loads (one per command, say), beside
 * those it declares. Their keys are the fragment's own, stored and set as any other's. */
export interface MoreSettingsApi {
  settings(): Promise<{
    /** Groups under one already there ("agent-policy.files"), or new ones; in this order. */
    groups?: readonly { id: string; title: string; description?: string; icon?: string }[];
    settings: readonly ComputedSetting[];
  }>;
}

/** Provided by any number of fragments (`provide(MoreSettings, …)`), on the workspace. */
export const MoreSettings = adapter<MoreSettingsApi>("more-settings");

/** In a help page's `views`: every file's editor or viewer that no page names by its type. */
export const ANY_EDITOR = "editor";

/** A page of the help. Its texts are English; the fragment's messages translate them, under
 * `help.<id>.title`, `help.<id>.text` and `help.<id>.keywords` (separated by commas). */
export interface HelpTopic {
  /** Its id among the fragment's own: small letters, digits and hyphens (the full id is
   * "<fragment id>/<id>"). */
  id: string;
  /** The group of the contents it is in (`HelpGroup`). */
  group: string;
  /** Lower first in its group (0 by default); then as contributed. */
  order?: number;
  title: string;
  /** Markdown: headings, paragraphs, lists, bold, italic and code. `[text](help:<id>)` goes to
   * another page: one of the fragment's own by its short id, any other by its full id. */
  text: string;
  /** Words people look for it with that its text does not use; pages that share them are
   * related. */
  keywords?: readonly string[];
  /** The types of the views it explains: its page opens for them (F1); or `ANY_EDITOR`. */
  views?: readonly string[];
  /** The commands it explains, by id: those in a menu are listed with their menu and key. */
  commands?: readonly string[];
  /** Pages always given as related, by id as in a link, before those found by their words. */
  related?: readonly string[];
}

/** A group of the help's contents; any fragment may declare it, others add pages to it.
 * Translated as `help.groups.<id>`. */
export interface HelpGroup {
  id: string;
  title: string;
  /** Lower first. */
  order?: number;
}

/** A word of the application explained; a search for one of its synonyms finds what uses it.
 * Translated under `help.terms.<id>.term`, `.definition` and `.synonyms` (separated by commas). */
export interface HelpTerm {
  id: string;
  term: string;
  definition: string;
  synonyms?: readonly string[];
}

export interface HelpContribution {
  groups?: readonly HelpGroup[];
  topics?: readonly HelpTopic[];
  terms?: readonly HelpTerm[];
}

/** What a fragment adds to the help, read each time the help is shown. */
export interface HelpSourceApi {
  help(): HelpContribution | Promise<HelpContribution>;
}

/** Provided by any number of fragments (`provide(HelpSource, …)`), on the workspace; shown by
 * `system.help`, in an application that has it. */
export const HelpSource = adapter<HelpSourceApi>("help-source");

/** The longest notification a caller sends, in characters. */
export const MAX_MESSAGE = 2000;
/** The longest language tag, in characters (BCP 47's longest useful tags are shorter). */
export const MAX_LOCALE = 35;

const Shown = s.object({ surfaceId: s.string({ description: "The view's id" }) });
const Scope = ["user", "workspace"] as const;

/** Publishes the workbench (menus, dialogs, notifications) or finds it open. */
export const ShowWorkbench = command("show", {
  title: "Show the workbench",
  categories: ["Workspace"],
  tags: ["workbench"],
  access: "read", // every member's page asks for it as it starts
  input: {},
  output: Shown,
});
/** Opens the settings dialog (the settings every fragment registered, by group), at `group`. */
export const ShowSettings = command("settings", {
  title: "Settings",
  categories: ["Workspace"],
  tags: ["settings"],
  input: { group: s.optional(s.string({ description: "The settings group to open at (its id)" })) },
  output: Shown,
});
/** Opens the settings at where the application runs, from which it moves to a server. */
export const MoveApplication = command("move-application", {
  title: "Move This Application…",
  categories: ["Workspace"],
  tags: ["settings"],
  input: {},
  output: Shown,
});
/** Opens the Outline panel: the headings, declarations or other parts of the document worked in,
 * as its editor gives them to the page. */
export const ShowOutline = command("outline", {
  title: "Outline",
  categories: ["Files"],
  tags: ["about", "files"],
  access: "read",
  input: {},
  output: Shown,
});
/** Opens the Properties panel: the values of what is selected in the document worked in, or of the
 * document itself, as its editor gives them to the page. */
export const ShowProperties = command("properties", {
  title: "Properties",
  categories: ["Files"],
  tags: ["about", "files"],
  access: "read",
  input: {},
  output: Shown,
});
/** A page says which files' editors its tabs show, all of them, each time they change: an editor is
 * shared by every page, and each page has its own tabs. The answer: the editors that pages showed
 * and none does any more (`unused`), which the page closes; and all that no page shows (`free`),
 * which a page with no tabs yet may show. A page that closes says so (`leaving`): one that only lost
 * its connection keeps its editors open, since what was typed there may still come. `asked` counts
 * the views asked to the front until now: a page that starts passes over those. */
export const PageTabs = command("page-tabs", {
  title: "A page's tabs",
  categories: ["Workspace"],
  tags: ["workbench.write"],
  access: "read",
  input: {
    page: s.string({ description: "The page, by the id its connection claims" }),
    open: s.array(s.string(), { description: "The ids of the editors it shows" }),
    leaving: s.optional(s.boolean({ description: "Whether the page is closing" })),
  },
  output: s.object({
    unused: s.array(s.string()),
    free: s.array(s.string()),
    asked: s.number(),
  }),
});
/** A page says what it keeps of a view it draws (`ViewState`: its scroll, an editor's cursor), soon
 * after it changes, and as the view goes. It is the caller's own: their pages alone start from it when
 * they draw the view. An empty one is forgotten. `kept` is false when it is too long. */
export const KeepViewState = command("keep-view-state", {
  title: "Keep a view's state",
  categories: ["Workspace"],
  tags: ["workbench.write"],
  access: "read", // of the caller's own pages: a member who only reads has it too
  input: {
    view: s.string({ description: "The view's id" }),
    state: s.json<Readonly<Record<string, unknown>>>({
      type: "object",
      description: "Its parts, by name",
    }),
    page: s.optional(s.string({ description: "The page, by the id its connection claims" })),
  },
  output: s.object({ kept: s.boolean() }),
});
/** A page that starts asks for the states kept for its member, each in a view object of its own
 * (`viewStateId`), before it draws their views. */
export const OpenViewStates = command("open-view-states", {
  title: "The states of the views",
  categories: ["Workspace"],
  tags: ["workbench"],
  access: "read",
  input: {},
  output: s.object({ opened: s.array(s.string()) }),
});
/**
 * Sets a setting: `key` is "<fragment-id>/<key>"; `scope` "workspace" (this runtime, the default)
 * or "user" (the profile, every runtime of the user's). A `value` of null resets it there. Every
 * open view reloads (the runtime's `Settings`), since each of them may read it.
 */
export const SetSetting = command("set-setting", {
  title: "Set a setting",
  categories: ["Workspace"],
  tags: ["settings.write"],
  input: {
    key: s.string({ pattern: /^[^/]+\/[^/]+$/, description: 'The setting, "<fragment id>/<key>"' }),
    value: s.unknown({ description: "Its value; null resets it in the scope" }),
    scope: s.optional(
      s.enum(Scope, {
        description: '"workspace" (this runtime, the default) or "user" (the profile)',
      }),
    ),
  },
  output: s.object({ key: s.string() }),
});
/** Sets the interface language (the User scope unless told), or asks it in a dialog. */
export const SetLanguage = command("set-language", {
  title: "Display Language…",
  categories: ["Workspace"],
  tags: ["settings.write"],
  input: {
    locale: s.optional(
      s.string({
        maxLength: MAX_LOCALE,
        description: 'A BCP 47 language tag ("fr", "pt-BR"); asked in a dialog when absent',
      }),
    ),
    scope: s.optional(
      s.enum(Scope, { description: '"user" (the profile, the default) or "workspace"' }),
    ),
  },
  output: s.object({ locale: s.string({ description: "The language set" }) }),
  errors: {
    "not-a-language": s.object(
      { locale: s.string() },
      { description: 'Not a language tag: "{locale}"' },
    ),
    "no-page": s.object(
      {},
      { description: "No page is open to ask the language on: give the locale" },
    ),
  },
});
/** Switches the theme between light and dark, for whoever runs it (the User scope). */
export const ToggleTheme = command("toggle-theme", {
  title: "Toggle Dark Mode",
  categories: ["Workspace"],
  tags: ["settings.write"],
  access: "read", // it changes how the page looks to whoever runs it, nothing else
  input: {
    shown: s.optional(
      s.enum(["light", "dark"], {
        description: "The theme on show, which only a page knows when it is the system's",
      }),
    ),
  },
  output: s.object({ theme: s.enum(["light", "dark"]) }),
});
/** Keeps which perspective (`Perspective`) the caller works in, for their other devices: the page
 * that runs it shows it already. */
export const ChoosePerspective = command("choose-perspective", {
  title: "Choose a Perspective",
  categories: ["Workspace"],
  tags: ["workbench.write"],
  access: "read", // it changes how the page looks to whoever runs it, nothing else
  input: { perspective: s.string({ minLength: 1, maxLength: 128, description: "Its id" }) },
  output: s.object({ perspective: s.string() }),
});
/** Keeps where the caller wants views to stand in a perspective, over what its application says: an
 * update of that application changes nothing of it. */
export const PlaceViews = command("place-views", {
  title: "Place Views",
  categories: ["Workspace"],
  tags: ["workbench.write"],
  description: "Puts views in other places of a perspective, for the caller alone.",
  access: "read", // it changes how the page looks to whoever runs it, nothing else
  input: {
    perspective: s.string({ minLength: 1, maxLength: 128, description: "Its id" }),
    views: s.record(s.array(s.string({ maxLength: 128 }), { maxItems: 24 }), {
      description:
        "Those to put elsewhere: by the command that opens a view, the ids of the places it stands in (none: in no place). Empty: every view as its author has it",
    }),
  },
  output: s.object({ perspective: s.string() }),
  errors: { "too-many": s.object({}, { description: "No room for more of your own" }) },
});

const PlaceOf = s.object({
  id: s.optional(s.string({ minLength: 1, maxLength: 64, description: "Unique here" })),
  title: s.union([s.string({ minLength: 1, maxLength: 60 }), s.record(s.string())], {
    description: "What one does there, in a word",
  }),
  icon: s.optional(s.string({ maxLength: 64, description: "One the page draws by name" })),
  views: s.array(s.unknown(), {
    maxItems: 60,
    description: "The commands that open its views, in their order",
  }),
  takes: s.optional(
    s.array(s.string({ maxLength: 64 }), {
      maxItems: 20,
      description: "Tags: a view installed later whose command has one comes here too",
    }),
  ),
});
/** Keeps places under a name, as a perspective of the caller's own; asks the name when absent. What an
 * agent proposes is kept once the person says yes. */
export const SavePerspective = command("save-perspective", {
  title: "Save Perspective",
  categories: ["Workspace"],
  tags: ["workbench.write"],
  description:
    "Keeps places with their views under a name, for a kind of work. Use list-perspectives first for the commands that open views. The person is asked before what an agent proposes is kept.",
  access: "read", // the caller's own; `shared` needs more
  expose: ["agent"],
  input: {
    perspective: s.optional(
      s.string({
        maxLength: 128,
        description: "One of the caller's, to change; absent: a new one",
      }),
    ),
    title: s.optional(s.string({ maxLength: 60, description: "Its name" })),
    icon: s.optional(s.string({ maxLength: 64, description: "One the page draws by name" })),
    places: s.array(PlaceOf, {
      minItems: 1,
      maxItems: 12,
      description: "In their order: the first is in front at first",
    }),
    without: s.optional(
      s.array(s.string({ maxLength: 128 }), {
        maxItems: 200,
        description: "Commands of views that no place takes by their tags",
      }),
    ),
    shared: s.optional(s.boolean({ description: "Whether everyone here may choose it" })),
  },
  output: s.object({
    perspective: s.nullable(s.string({ description: "Its id; null when the person said no" })),
  }),
  errors: {
    "no-such-view": s.object(
      { commands: s.array(s.string()) },
      { description: "No view opens with: {commands}" },
    ),
    "too-many": s.object({}, { description: "No room for more perspectives: delete one first" }),
    "not-yours": s.object({}, { description: "Somebody else made this perspective" }),
    "no-such-perspective": s.object(
      {},
      { description: "No perspective of yours has this id: leave it out for a new one" },
    ),
    "no-page": s.object({}, { description: "No page is open to ask on: give a title" }),
  },
});
/** Lets everyone in the workspace choose a perspective the caller made, or the caller alone again. */
export const SharePerspective = command("share-perspective", {
  title: "Share Perspective",
  categories: ["Workspace"],
  tags: ["workbench.share"],
  input: {
    perspective: s.string({ maxLength: 128, description: "One of the caller's" }),
    shared: s.boolean({ description: "Whether everyone here may choose it" }),
    confirm: s.optional(s.boolean({ description: "false: the caller asked already" })),
  },
  output: s.object({ shared: s.boolean() }),
  errors: { "not-yours": s.object({}, { description: "Somebody else made this perspective" }) },
});
/** Deletes a perspective the caller made, asking first and with a way back; an owner stops the
 * sharing of somebody's so. */
export const DeletePerspective = command("delete-perspective", {
  title: "Delete Perspective",
  categories: ["Workspace"],
  tags: ["workbench.write"],
  access: "read", // the caller's own
  input: {
    perspective: s.string({ maxLength: 128, description: "Its id" }),
    confirm: s.optional(s.boolean({ description: "false: the caller asked already" })),
  },
  output: s.object({ deleted: s.boolean() }),
  errors: { "not-yours": s.object({}, { description: "Somebody else made this perspective" }) },
});
/** The perspectives that people made, those the caller may choose, and the views there are. */
export const ListPerspectives = command("list-perspectives", {
  title: "List Perspectives",
  categories: ["Workspace"],
  tags: ["workbench.read"],
  description:
    "The perspectives people saved here, and every view that a place may hold: the command that opens it, its title and its tags.",
  access: "read",
  expose: ["agent"],
  input: {},
  output: s.object({
    perspectives: s.array(
      s.object({
        perspective: s.string({ description: "Its id" }),
        title: s.string(),
        mine: s.boolean(),
        shared: s.boolean(),
        places: s.array(s.object({ title: s.string(), views: s.array(s.string()) })),
      }),
    ),
    views: s.array(s.object({ command: s.string(), title: s.string(), tags: s.array(s.string()) })),
  }),
});

/** A notification for whoever runs it (their page, their agent), and for everyone when the
 * runtime itself does; a fragment tells others with the `Workbench` adapter. No actions here: a button runs a command as
 * whoever clicks it, so only a fragment's own code (the `Workbench` adapter) adds them, never a
 * caller of this command (an agent). */
export const Notify = command("notify", {
  title: "Notify",
  categories: ["Workspace"],
  tags: ["workbench.write"],
  input: {
    level: s.optional(s.enum(LEVELS, { description: "How it shows: info by default" })),
    message: s.string({
      pattern: /\S/,
      maxLength: MAX_MESSAGE,
      description: `What it says (1 to ${MAX_MESSAGE} characters)`,
    }),
  },
  output: s.object({ ok: s.literal(true) }),
});

/** What the fragments found by a text, each thing with the command that opens it (`Findable`). */
export const FindThings = command("find-things", {
  title: "Find Files, Chats and More",
  categories: ["Workspace"],
  tags: ["workbench.read"],
  access: "read",
  input: {
    query: s.string({ pattern: /\S/, description: "A part of a title or of what was said" }),
    without: s.optional(
      s.array(s.string(), { description: "What is not asked: the ids of their providers" }),
    ),
  },
  output: s.object({
    found: s.array(
      s.object({
        title: s.string({ description: "Its name" }),
        kind: s.string({ description: "What it is" }),
        icon: s.optional(s.string({ description: "Its icon" })),
        detail: s.optional(s.string({ description: "The passage found, or its folder" })),
        command: s.string({ description: "The command that opens it" }),
        args: s.optional(s.record(s.unknown(), { description: "Its arguments" })),
      }),
    ),
  }),
});

/** The workbench view object changed (a notification, a dialog, a focus): it reloads. */
export const WorkbenchChanged = change<Record<string, never>>("workbench-changed");
/** A member's dialogs or notifications changed: the members' dialogs views reload. */
export const DialogsChanged = change<{ user: string }>("dialogs-changed");
/** The project a member works in changed (`WorkbenchApi.projectOf`). */
export const ProjectChosen = change<{ user: string }>("project-chosen");
