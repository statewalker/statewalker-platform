// The workbench's view objects:
//
//   workbench (one per workspace)  data: menus (each item with the `access` its command asks for;
//            the menu bar's menus, the status bar's and the
//            activity bar's items, and every other menu, for the views whose context menus name
//            them), the dialog on show, notifications, focus
//            (the view last brought to the front: { id, n }, n counting requests), and
//            the user's preferences the page applies: locale, texts (the page's own, in it),
//            the workspace's theme, style and accent. Every title is in the interface language (fragments/l10n).
//            actions: run {command, args}  runs a command WITHOUT waiting for it (a command may
//                                          ask a dialog, answered by this object's own action);
//                                          its failure becomes an error notification; the view
//                                          it opened comes to the front on the page that ran it
//                                          (its `page`)
//                     answer {id, choice, values}, dismiss {id}
//            The page draws it as the menu bar, a modal dialog and toasts (one app component,
//            `Workbench`, core.shell.browser/src/components.tsx), not as a panel. Its
//            dialog is one anyone connected answers: a dialog `answeredBy` a member shows in
//   dialogs (one per member, `params.user`: served to that member alone, #328)  data: dialog (the
//            oldest waiting for them), notifications (their own, #415), focus (the
//            view last brought to the front on one of their pages, `page`), level (what they may
//            do here: the page leaves out the menu items above it), look (their theme, style and
//            accent; `chosen`: those of their own); actions: answer {id,
//            choice, values}, run {command, args}, dismiss {id}. The page draws it as a modal
//            (`WorkbenchDialog`) and toasts, not as a panel.
//   settings (open while the settings dialog shows)  data: groups (the settings groups as a tree,
//            parents first, each with its parent), settings (every registered setting: its group,
//            schema, value, where the value came from, and its value in each scope), pages (items
//            of the menu "settings": a fragment's own page, the S3 storages say).
//            actions: set {key, value, scope} (null resets), run {command}; close (every view's)
//            closes the dialog. The page draws it as a modal, not a panel (SettingsDialog).
//   browser-data (a group of the settings dialog)  no data: what the page's browser keeps, which
//            the page alone can read and draws (BrowserData).
//   you      (a group of the settings dialog)  no data: who the page's browser signs in as (You).
//   outline (one per member, `params.user`)  no data: the parts of the document worked in, which
//            its editor gives the page (core.sdk/client's `outline`); the page draws it (Outline).
//   properties (one per member)  no data either: the values of what is selected in it (Properties).
//
// Source: statewalker-platform system.workbench (menus, the menu bar, dialogs, notifications) and
// system.settings (categories, the settings page), as apps/files uses them; the settings dialog
// after Theia's preferences view (groups as a tree, search, User and Workspace scopes, reset).

import type {
  CommandToken,
  Ctx,
  SettingSpec,
  SettingsGroup,
  Workspace,
} from "@statewalker/core.sdk";
import { declare, Projects, Settings, Views, viewType } from "@statewalker/core.sdk";
import { L10n, type Translate } from "@statewalker/system.l10n/api";
import {
  ACCENT_SETTING,
  ACTIVITYBAR,
  type ComputedSetting,
  DialogsChanged,
  MENU_BAR_SETTING,
  MoreSettings,
  type MoreSettingsApi,
  noticeOf,
  OUTLINE_TYPE,
  PROPERTIES_TYPE,
  SetSetting,
  STARTBAR,
  STATUSBAR,
  STYLE_SETTING,
  ID as WORKBENCH,
  Workbench,
  WorkbenchChanged,
} from "./api.js";
import { chooseLook, ownLook, sharedLook } from "./look.js";
import { perspectiveOf, perspectivesFor } from "./perspective.js";
import { DIALOGS_TYPE, levelOf, WORKBENCH_TYPE, type WorkbenchState } from "./state.js";

export const SETTINGS_TYPE = declare(WORKBENCH).key("settings");
export const APPEARANCE_TYPE = declare(WORKBENCH).key("appearance");
export const BROWSER_DATA_TYPE = declare(WORKBENCH).key("browser-data");
export const PLACE_TYPE = declare(WORKBENCH).key("place");
export const YOU_TYPE = declare(WORKBENCH).key("you");
export const PEOPLE_TYPE = declare(WORKBENCH).key("people");
export const USE_TYPE = declare(WORKBENCH).key("use");

/** The menu bar's menus, in this order; other menus without a "/" follow, but for those shown
 * elsewhere: the settings' pages, and what only the list of commands (Ctrl+P) has. */
const BAR: Record<string, string> = {
  file: "File",
  edit: "Edit",
  view: "View",
  run: "Run",
  help: "Help",
};

/** The `page.*` keys of the workbench's bundles: the page's texts. */
const pageKeys = (workspace: Workspace) =>
  workspace.registry
    .bundles()
    .filter((b) => b.namespace === WORKBENCH)
    .flatMap((b) => Object.keys(b.messages).filter((k) => k.startsWith("page.")));

type Group = SettingsGroup & { parent?: string; source?: string };

/** The settings the runtime's fragments declare, then those they work out now (`MoreSettings`),
 * each group of theirs after its parent's others. */
async function everySetting(workspace: Workspace) {
  const declared = workspace.registry.settings();
  const groups: Group[] = [...declared.groups];
  const settings: ((SettingSpec | ComputedSetting) & { source: string; default?: unknown })[] = [
    ...declared.settings,
  ];
  for (const p of workspace.registry.match(workspace, MoreSettings.id)) {
    const more = await (p.create(workspace) as MoreSettingsApi).settings();
    for (const group of more.groups ?? []) {
      const parent = group.id.includes(".") ? group.id.slice(0, group.id.lastIndexOf(".")) : "";
      const last = groups.findLastIndex((g) => g.id === parent || g.id.startsWith(`${parent}.`));
      const at = parent && last >= 0 ? last + 1 : groups.length;
      groups.splice(at, 0, { ...group, ...(parent ? { parent } : {}), source: p.source });
    }
    for (const spec of more.settings)
      settings.push({ ...spec, key: `${p.source}/${spec.key}`, source: p.source });
  }
  return { groups, settings };
}

const stateOf = (ctx: Ctx) => ctx.workspace.require(Workbench) as WorkbenchState;

/** The command a menu item or a button names, by its id: the runtime runs it as the caller. */
const byId = (id: string) => ({ kind: "command", id }) as CommandToken<object, unknown>;

/** The caller works in the project of the file the view `id` shows, if it shows one: a file of no
 * project, or a view of none, leaves the project they worked in. */
async function workOnFile(ctx: Ctx, id: string): Promise<void> {
  const params = (await ctx.get(Views).get(id))?.params;
  // a rendition (`resource+html://…`) names the file it is made from
  const uri = params?.source ?? params?.uri;
  if (typeof uri !== "string" || !uri || !ctx.workspace.registry.has(Projects.id)) return;
  const { caller } = ctx;
  const project = await ctx
    .get(Projects)
    .of(uri, caller ? { caller } : {})
    .catch(() => undefined);
  if (project) stateOf(ctx).workOn(project.uri, callerOf(ctx) ?? "");
}

/** Runs a menu item's or a button's command as the action's caller, WITHOUT waiting for it: the
 * view it opened comes to the front on their page, its failure becomes a notification of theirs.
 * `show`: what it answers is shown too, when it opens no view. */
function start(input: Record<string, unknown>, ctx: Ctx): void {
  const state = stateOf(ctx);
  // before it runs: a session that is over by then refuses the action itself, and one that ends
  // meanwhile still leaves somebody to tell
  const user = callerOf(ctx);
  const command = String(input.command);
  const args = (input.args ?? {}) as object;
  const shown = async (result: unknown) => {
    const { caller } = ctx;
    const views = input.show ? ctx.get(Views) : undefined;
    const opened = !!(result as { surfaceId?: unknown } | null)?.surfaceId;
    if (!views?.show || opened) return result;
    const call = { command, args, result, ...(caller ? { caller } : {}) };
    const surfaceId = await views.show(call, { zone: "main" });
    return surfaceId ? { surfaceId } : result;
  };
  void ctx.runtime
    .run(byId(command), args)
    .then(shown)
    .then((output) => state.focusOutput(output, { user, page: input.page }))
    .catch((e) => {
      const { message, actions } = noticeOf(e);
      state.notify("error", message, { ...(user && { user }), ...(actions && { actions }) });
    });
}

/** The user an action runs as (none: the runtime's own). */
const callerOf = (ctx: Ctx) =>
  ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }).user : undefined;

/** Answers a dialog as the action's caller (none: the runtime's own). */
async function answer({ input, ctx }: { input: Record<string, unknown>; ctx: Ctx }) {
  stateOf(ctx).answer(
    String(input.id),
    {
      choice: String(input.choice ?? "cancel"),
      values: (input.values ?? {}) as Record<string, string | boolean>,
    },
    callerOf(ctx),
  );
}

/** Shows in a slot what the slot's own call gives (`{ view, slot, go? }`, `ViewsApi.fill`), as the
 * member whose page draws it. */
async function fill({ input, ctx }: { input: Record<string, unknown>; ctx: Ctx }) {
  const { caller } = ctx;
  const target = { slot: String(input.slot), in: String(input.view) };
  const filled = ctx.get(Views).fill?.(target, {
    ...(caller ? { caller } : {}),
    go: input.go === true,
  });
  // not waited for (a view's actions run one after the other); the slot says what fails
  filled?.catch(() => {});
}

export const views = () => [
  viewType({
    type: WORKBENCH_TYPE,
    on: [WorkbenchChanged],
    data: [
      "menus",
      "dialog",
      "notifications",
      "focus",
      "moves",
      "locale",
      "texts",
      "theme",
      "style",
      "accent",
      "menuBar",
      // the views the settings' groups show: drawn in the dialog, never as tabs
      "settingsViews",
      // the fragments that run: with another list the page asks anew what its places are
      "fragments",
    ],
    async load(object, ctx) {
      const { workspace } = ctx;
      const l10n = ctx.get(L10n);
      const t = await l10n.translator(WORKBENCH);
      const items = await l10n.menus(workspace.registry.menus());
      const names = [...new Set(items.map((m) => m.menu))];
      const bar = [
        ...Object.keys(BAR),
        ...names.filter(
          (n) => !(n in BAR) && !n.includes("/") && !["settings", "commands"].includes(n),
        ),
      ];
      object.data.menus = {
        bar: (
          await Promise.all(
            bar.map(async (id) => ({
              id,
              title: t(`menus.${id}.title`, BAR[id] ?? id[0]?.toUpperCase() + id.slice(1)),
              items: items.filter((m) => m.menu === id),
              groups: await l10n.menuGroups(workspace.registry.menuGroups(id)),
            })),
          )
        ).filter((m) => m.items.length),
        // found by their names: a page of the settings too
        commands: items.filter((m) => ["commands", "settings"].includes(m.menu)),
        context: items.filter(
          (m) => m.menu.includes("/") && ![STATUSBAR, ACTIVITYBAR, STARTBAR].includes(m.menu),
        ),
        status: items.filter((m) => m.menu === STATUSBAR).map((m) => ({ align: "start", ...m })),
        activity: items.filter((m) => m.menu === ACTIVITYBAR),
        start: items.filter((m) => m.menu === STARTBAR),
      };
      object.data.fragments = workspace.registry.fragments();
      const state = stateOf(ctx);
      object.data.dialog = state.current();
      object.data.notifications = state.notifications;
      object.data.focus = state.focused;
      object.data.moves = state.movesOf();
      // the page's own texts in the interface language: every `page.*` key a bundle covers (the
      // page keeps the English inline), and the user's theme
      object.data.locale = t.locale;
      object.data.texts = Object.fromEntries(
        [...new Set(pageKeys(workspace))].flatMap((key) => {
          const text = t(key, "");
          return text ? [[key, text]] : [];
        }),
      );
      // the workspace's: what a member chose is in their own view (`dialogs`)
      const look = await sharedLook(ctx);
      object.data.theme = look.theme ?? "light";
      object.data.style = look.style ?? "";
      object.data.accent = look.accent ?? "";
      object.data.settingsViews = workspace.registry
        .settings()
        .groups.flatMap((g) => (g.view ? [g.view.id] : []));
      object.data.menuBar = (await ctx.get(Settings).get(MENU_BAR_SETTING)) !== false;
    },
    components: () => [{ id: "root", component: "Workbench" }],
    actions: {
      async run({ input, ctx }) {
        start(input, ctx);
      },
      fill,
      answer,
      async dismiss({ input, ctx }) {
        stateOf(ctx).dismiss(String(input.id));
      },
      /** The page shows this view in front (`{ id }`). */
      async activate({ input, ctx }) {
        if (!input.id) return;
        const id = String(input.id);
        stateOf(ctx).activate(id, callerOf(ctx));
        await workOnFile(ctx, id);
      },
    },
  }),

  viewType({
    type: DIALOGS_TYPE,
    on: [DialogsChanged],
    data: [
      "dialog",
      "onPages",
      "notifications",
      "withdrawn",
      "focus",
      "moves",
      "level",
      "look",
      "chosen",
      "perspective",
      "perspectives",
      "placed",
      "placeable",
    ],
    async load(object, ctx) {
      const user = object.params.user;
      const state = stateOf(ctx);
      const member = typeof user === "string" && user ? user : undefined;
      object.data.dialog = member ? state.current(member) : null;
      object.data.onPages = member ? state.currentOn(member) : {};
      object.data.notifications = member ? state.notificationsOf(member) : [];
      object.data.withdrawn = member ? state.withdrawnOf(member) : [];
      object.data.focus = member ? state.focusedOf(member) : null;
      object.data.moves = member ? state.movesOf(member) : [];
      object.data.level = member ? (levelOf(ctx.runtime, member) ?? null) : null;
      object.data.perspective = await perspectiveOf(ctx, member);
      Object.assign(
        object.data,
        member
          ? await perspectivesFor(ctx, ctx.workspace, member)
          : { perspectives: [], placed: {}, placeable: [] },
      );
      // how the page looks to them, and what of it they chose themselves
      object.data.chosen = member ? await ownLook(ctx, member) : {};
      object.data.look = { ...(await sharedLook(ctx)), ...(object.data.chosen as object) };
    },
    components: () => [{ id: "root", component: "WorkbenchDialog" }],
    // for those who only read too: what a text shows is drawn (`fill` runs reading commands
    // alone), their views follow the project of the file in front of them, and the menus' reading
    // commands run from here, the workbench object taking no action of theirs: the runtime
    // refuses them every other command, and what one asks or tells them is theirs alone
    readerActions: ["fill", "activate", "run", "answer", "dismiss"],
    actions: {
      answer,
      fill,
      /** Its member's page shows this view in front (`{ id }`). */
      async activate({ input, ctx }) {
        if (!input.id) return;
        const id = String(input.id);
        stateOf(ctx).activate(id, callerOf(ctx));
        await workOnFile(ctx, id);
      },
      // a notification's button, and a menu item of a member who only reads: its command, run as
      // whoever clicks it (the member)
      async run({ input, ctx }) {
        start(input, ctx);
      },
      async dismiss({ input, ctx, object }) {
        const user = object.params.user;
        if (typeof user === "string" && user) stateOf(ctx).dismiss(String(input.id), user);
      },
    },
  }),

  viewType({
    type: SETTINGS_TYPE,
    data: ["groups", "settings", "pages", "on", "at"],
    async load(object, ctx) {
      const { workspace } = ctx;
      const settings = ctx.get(Settings);
      const l10n = ctx.get(L10n);
      const { groups, settings: specs } = await everySetting(workspace);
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
          const { lacks, ...shown } = spec as SettingSpec & typeof spec;
          // the other settings are shown though one can't tell
          const lacking = lacks && (await lacks.when(workspace).catch(() => false));
          return {
            ...shown,
            ...(lacking ? { lacks: t(`${key}.lacks`, lacks.text) } : {}),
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
            value: value ?? spec.default ?? null,
            from,
            default: scopes.default ?? spec.default ?? null,
            user: scopes.user ?? null,
            workspace: scopes.workspace ?? null,
          };
        }),
      );
      object.data.pages = await l10n.menus(workspace.registry.menus("settings"));
      object.data.on = stateOf(ctx).settingsOn();
      object.data.at = stateOf(ctx).settingsAt();
      // the views groups show, open while the dialog is (not waited for: a view's load may read
      // the settings, and this load holds them)
      const views = ctx.get(Views);
      for (const g of groups) if (g.view) void views.open(g.view);
    },
    // A setting set elsewhere (a command, an agent) shows here at once: the runtime's `Settings`
    // reloads every open view when one is set.
    components: () => [{ id: "root", component: "SettingsDialog" }],
    actions: {
      async set({ input, ctx }) {
        await ctx.runtime.run(SetSetting, {
          key: String(input.key),
          value: input.value ?? null,
          scope: input.scope === "user" ? "user" : "workspace",
        });
      },
      async run({ input, ctx }) {
        start({ command: input.command, page: input.page }, ctx);
      },
      /** The dialog closes on the page that says so (`page`); the last one closes the view. */
      async leave({ input, ctx }) {
        const state = stateOf(ctx);
        if (state.closeSettings(input.page ? String(input.page) : undefined)) state.endSettings();
      },
    },
  }),
  viewType({
    type: APPEARANCE_TYPE,
    title: "Appearance",
    data: [],
    components: () => [{ id: "root", component: "Appearance" }],
    actions: {
      /** The person's own style or accent; "" is the application's. */
      async choose({ input, ctx }) {
        const key = { style: STYLE_SETTING, accent: ACCENT_SETTING }[String(input.key)];
        if (!key) return;
        const value = String(input.value ?? "") || null;
        await chooseLook(ctx, callerOf(ctx), key, value);
      },
    },
  }),
  viewType({
    type: BROWSER_DATA_TYPE,
    title: "Data kept in this browser",
    data: [],
    components: () => [{ id: "root", component: "BrowserData" }],
  }),
  viewType({
    type: PLACE_TYPE,
    title: "Where it runs",
    data: [],
    components: () => [{ id: "root", component: "Place" }],
  }),
  viewType({
    type: YOU_TYPE,
    title: "You",
    data: [],
    components: () => [{ id: "root", component: "You" }],
  }),
  viewType({
    type: USE_TYPE,
    title: "Storage and use",
    data: [],
    components: () => [{ id: "root", component: "Use" }],
  }),
  viewType({
    type: PEOPLE_TYPE,
    title: "People",
    data: [],
    components: () => [{ id: "root", component: "People" }],
  }),
  viewType({
    type: OUTLINE_TYPE,
    title: "Outline",
    icon: "list-tree",
    // right of the document: it follows what is worked in
    place: { zone: "aside", width: 280 },
    data: [],
    components: () => [{ id: "root", component: "Outline" }],
  }),
  viewType({
    type: PROPERTIES_TYPE,
    title: "Properties",
    icon: "sliders-horizontal",
    place: { zone: "aside", width: 280 },
    data: [],
    components: () => [{ id: "root", component: "Properties" }],
  }),
];
