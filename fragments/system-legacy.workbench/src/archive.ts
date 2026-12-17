// The fragment's own files. `fragment.jsonc` and `fragment.client.jsonc` at the package root are
// the same documents as written on disk (a test keeps them equal), so the folder is the fragment
// and the host gets its archive without reading files.
import type { FragmentFiles } from "@statewalker/kernel-legacy.core";

/** The fragment's id (a core fragment: the reserved `system.` prefix). */
export const SYSTEM_WORKBENCH_ID = "system.workbench";

/** The short id of the point views are contributed on. */
export const VIEWS_POINT = "views";

/** A view id: lowercase letters and digits, inner hyphens, at most 64 characters. */
export const VIEW_ID_PATTERN = "^[a-z][a-z0-9]*(-[a-z0-9]+)*$";

/** The short id of the point default layouts are contributed on. */
export const LAYOUTS_POINT = "layouts";

/** The workbench's zones and device modes, as the points' schemas name them. */
const ZONE_NAMES = ["center", "left", "right", "bottom"] as const;
const MODE_NAMES = ["phone", "tablet", "desktop"] as const;

/** A view's identity, `<fragment-id>/<view-id>`. */
export const VIEW_IDENTITY_PATTERN = "^[a-z][a-z0-9.-]*/[a-z][a-z0-9]*(-[a-z0-9]+)*$";

/** The short id of the point menu entries are contributed on. */
export const MENUS_POINT = "menus";

/** A menu id: `menubar`, `view/context`, `view/title`, or a submenu's id (`notes`, `org.x.tools`). */
export const MENU_ID_PATTERN = "^[a-z][a-z0-9.-]*(/[a-z][a-z0-9.-]*)*$";

/** A command's identity, `<fragment-id>/<command-id>` (as system.commands' keybindings name it). */
export const COMMAND_ID_PATTERN = "^[a-z][a-z0-9.-]*/[a-z][a-z0-9-]*$";

/** The short ids of the points dialogs and notifications are declared on. */
export const DIALOGS_POINT = "dialogs";
export const NOTIFICATIONS_POINT = "notifications";

/** The short ids of the status bar's and the activity bar's points. */
export const STATUSBAR_POINT = "statusbar";
export const ACTIVITYBAR_POINT = "activitybar";

/** The notification system.workbench raises when a command run from its chrome fails. */
export const COMMAND_FAILED_NOTIFICATION = "system.workbench/command-failed";

const KERNEL_SCHEMAS = "./node_modules/@statewalker/kernel-legacy.core/schemas";

/** An icon: a lucide icon's name in kebab case (`files`, `list-tree`), as the chrome draws it. */
const iconSchema = {
  description: "A lucide icon's name in kebab case (`files`, `list-tree`).",
  type: "string",
  pattern: VIEW_ID_PATTERN,
  maxLength: 64,
} as const;

/**
 * The data of an extension to `views`: one view, its id unique within the contributing
 * fragment, and its title. The view's component is the extension's lazy reference (a client
 * module export).
 */
export const viewSchema = {
  type: "object",
  required: ["id", "title"],
  additionalProperties: false,
  properties: {
    id: {
      description: "The view's id within its fragment; its identity is `<fragment-id>/<id>`.",
      type: "string",
      pattern: VIEW_ID_PATTERN,
      maxLength: 64,
    },
    title: { description: "The title its tab shows.", type: "string", minLength: 1 },
    zone: {
      description: "The zone it opens in unless asked otherwise; the centre by default.",
      enum: ZONE_NAMES,
    },
    multiple: {
      description:
        "The view opens as instances (one tab per instance, e.g. per file): `open-view` with an `instance`.",
      type: "boolean",
    },
    icon: { ...iconSchema, description: `The icon of its tab. ${iconSchema.description}` },
  },
} as const;

/**
 * The data of an extension to `layouts`: a default layout, the views each zone opens with, for
 * one device mode or (without `mode`) for every mode. A mode's default layout is every
 * contribution for it, in order; it applies until the user changes that mode's layout.
 */
export const layoutSchema = {
  type: "object",
  required: ["zones"],
  additionalProperties: false,
  properties: {
    mode: {
      description: "The device mode it is for; every mode when absent.",
      enum: MODE_NAMES,
    },
    zones: {
      description: "The views (`<fragment-id>/<view-id>`) each zone opens with, in tab order.",
      type: "object",
      additionalProperties: false,
      properties: Object.fromEntries(
        ZONE_NAMES.map((zone) => [
          zone,
          {
            type: "array",
            uniqueItems: true,
            items: { type: "string", pattern: VIEW_IDENTITY_PATTERN },
          },
        ]),
      ),
    },
    active: {
      description: "The view in front (on a phone, the one shown).",
      type: "string",
      pattern: VIEW_IDENTITY_PATTERN,
    },
  },
} as const;

/**
 * The data of an extension to `menus`: one entry of the menu `menu`, either a command (titled by
 * the command's label unless `title` is given) or a submenu (`submenu` names the menu it opens).
 * Entries are sorted by `group` (separated), then `order`, then title; `when` is a context
 * expression (`view == org.x/notes && !inputFocus`).
 */
export const menuSchema = {
  type: "object",
  required: ["menu"],
  additionalProperties: false,
  properties: {
    menu: {
      description:
        "The menu the entry is in: `menubar` (its entries are submenus), `view/context` (a view's context menu), `view/title` (a view's tab menu), or a submenu's id.",
      type: "string",
      pattern: MENU_ID_PATTERN,
      maxLength: 128,
    },
    command: {
      description: "The command the entry runs, `<fragment-id>/<command-id>`.",
      type: "string",
      pattern: COMMAND_ID_PATTERN,
    },
    submenu: {
      description: "The id of the menu the entry opens; with `title`.",
      type: "string",
      pattern: MENU_ID_PATTERN,
      maxLength: 128,
    },
    title: {
      description: "The entry's title; a command's label by default.",
      type: "string",
      minLength: 1,
    },
    group: {
      description:
        "Entries of one group sit together, groups in name order, separated. In `view/title`, the `navigation` group's entries with an icon show as buttons in the panel's header.",
      type: "string",
    },
    icon: { ...iconSchema, description: `The entry's icon. ${iconSchema.description}` },
    order: { description: "The entry's place in its group (0 by default).", type: "number" },
    when: {
      description: "A context expression; the entry shows only where it holds.",
      type: "string",
    },
  },
  oneOf: [{ required: ["command"] }, { required: ["submenu", "title"] }],
} as const;

/** An id within the declaring fragment, as views have. */
const localId = (what: string) => ({
  description: `The ${what}'s id within its fragment; its identity is \`<fragment-id>/<id>\`.`,
  type: "string",
  pattern: VIEW_ID_PATTERN,
  maxLength: 64,
});

const text = (description: string) => ({ description, type: "string", minLength: 1 }) as const;

/** The buttons of a dialog or a notification; the id picked is the answer's `action`. */
const actionsSchema = {
  description: "The buttons, in order; the one picked is the answer's `action`.",
  type: "array",
  minItems: 1,
  items: {
    type: "object",
    required: ["id", "label"],
    additionalProperties: false,
    properties: {
      id: { type: "string", pattern: VIEW_ID_PATTERN, maxLength: 64 },
      label: text("The button's text."),
      primary: { description: "The default button.", type: "boolean" },
    },
  },
} as const;

/**
 * The data of an extension to `dialogs`: a dialog a fragment raises by identity (the client
 * API's `dialogs.show(id, params)`), shown the same way for every fragment. Its texts may name
 * params as `{name}`. The answer is the action picked and, with `input`, the text typed.
 */
export const dialogSchema = {
  type: "object",
  required: ["id", "title"],
  additionalProperties: false,
  properties: {
    id: localId("dialog"),
    title: text("The dialog's title."),
    message: { description: "The text under the title.", type: "string" },
    input: {
      description: "A text field; what the user typed is the answer's `value`.",
      type: "object",
      required: ["label"],
      additionalProperties: false,
      properties: {
        label: text("The field's label."),
        placeholder: { type: "string" },
        value: { description: "The field's initial text.", type: "string" },
      },
    },
    choices: {
      description:
        "A list the user picks one of: the answer's `value` is the id of the choice picked. Either the choices, or `{param}` naming a param that holds them.",
      oneOf: [
        {
          type: "array",
          minItems: 1,
          items: {
            type: "object",
            required: ["id", "label"],
            additionalProperties: false,
            properties: {
              id: { type: "string", minLength: 1 },
              label: text("The choice's text."),
              description: { description: "A second line.", type: "string" },
            },
          },
        },
        { type: "string", pattern: "^\\{[\\w.-]+\\}$" },
      ],
    },
    severity: {
      description: "How the primary action is styled: `danger` makes it destructive.",
      enum: ["info", "warning", "danger"],
      default: "info",
    },
    actions: {
      ...actionsSchema,
      description: `${actionsSchema.description} One OK button when absent.`,
    },
  },
} as const;

/**
 * The data of an extension to `notifications`: a notification a fragment raises by identity
 * (the client API's `notifications.show(id, params)`), shown the same way for every fragment.
 * The answer is the action picked, or none when it is dismissed.
 */
export const notificationSchema = {
  type: "object",
  required: ["id", "title"],
  additionalProperties: false,
  properties: {
    id: localId("notification"),
    title: text("The notification's text."),
    message: { description: "A second line.", type: "string" },
    severity: { enum: ["info", "success", "warning", "error"], default: "info" },
    actions: actionsSchema,
  },
} as const;

/**
 * The data of an extension to `statusbar`: a text in the status bar, on the left by default,
 * running `command` when clicked. `when` is a context expression.
 */
export const statusItemSchema = {
  type: "object",
  required: ["id", "text"],
  additionalProperties: false,
  properties: {
    id: localId("item"),
    text: text(
      "What the item shows. `{key}` is filled from the active panel's context keys (or `activeView`, `activeInstance`); an item none of whose keys are set hides.",
    ),
    icon: { ...iconSchema, description: `An icon before the text. ${iconSchema.description}` },
    tooltip: { type: "string" },
    alignment: { enum: ["left", "right"], default: "left" },
    order: { description: "Its place on its side (0 by default).", type: "number" },
    command: {
      description: "The command a click runs.",
      type: "string",
      pattern: COMMAND_ID_PATTERN,
    },
    when: {
      description: "A context expression; the item shows only where it holds.",
      type: "string",
    },
  },
} as const;

/**
 * The data of an extension to `activitybar`: an entry of the activity bar that opens a view
 * (`<fragment-id>/<view-id>`), runs a command, or opens a menu.
 */
export const activityItemSchema = {
  type: "object",
  required: ["id", "title"],
  additionalProperties: false,
  properties: {
    id: localId("entry"),
    title: text("The entry's title (its tooltip and accessible name)."),
    icon: { ...iconSchema, description: `The entry's icon. ${iconSchema.description}` },
    order: { description: "Its place in the bar (0 by default).", type: "number" },
    view: {
      description: "The view it opens, `<fragment-id>/<view-id>`.",
      type: "string",
      pattern: "^[a-z][a-z0-9.-]*/[a-z][a-z0-9-]*$",
    },
    command: {
      description: "The command it runs.",
      type: "string",
      pattern: COMMAND_ID_PATTERN,
    },
    menu: {
      description: "The menu it opens (a `menus` menu id), shown while the menu has entries.",
      type: "string",
      minLength: 1,
      maxLength: 128,
    },
    position: {
      description: "`bottom` puts it in the group at the bar's foot (a Manage gear, say).",
      enum: ["top", "bottom"],
    },
  },
  oneOf: [{ required: ["view"] }, { required: ["command"] }, { required: ["menu"] }],
} as const;

export const fragmentManifest = {
  $schema: `${KERNEL_SCHEMAS}/fragment.v1.schema.json`,
  id: SYSTEM_WORKBENCH_ID,
  version: "0.1.0",
  name: "Workbench",
  description: "The workbench: views contributed by fragments, shown in one dockview.",
  engines: { platform: "*" },
  aspects: { client: {} },
};

/** The input of `open-surface`: the surface, and the title its tab shows. */
const surfaceInput = (withTitle: boolean) => ({
  type: "object",
  required: ["surfaceId"],
  additionalProperties: false,
  properties: {
    surfaceId: { type: "string", minLength: 1, maxLength: 256 },
    ...(withTitle ? { title: { type: "string", minLength: 1, maxLength: 256 } } : {}),
  },
});

/** A command of the workbench's own, its handler an export of the fragment's client module. */
const command = (operationId: string, summary: string, withTitle: boolean, handler: string) => ({
  point: "commands",
  data: {
    operation: {
      operationId,
      summary,
      requestBody: { content: { "application/json": { schema: surfaceInput(withTitle) } } },
      responses: {
        "200": {
          description: "Done",
          content: {
            "application/json": { schema: { type: "object", additionalProperties: false } },
          },
        },
      },
    },
  },
  reference: { module: "./index.js", export: handler },
});

/** A command of the workbench's own for fragments: JSON in, JSON out, never offered by the chrome. */
const viewCommand = (
  operationId: string,
  summary: string,
  description: string,
  input: Record<string, unknown>,
  output: Record<string, unknown>,
  handler: string,
) => ({
  point: "commands",
  data: {
    operation: {
      operationId,
      summary,
      description,
      // For fragments to call with an input (and agents' answers would show nowhere).
      "x-chrome": false,
      requestBody: {
        required: true,
        content: { "application/json": { schema: input } },
      },
      responses: {
        "200": { description: "Done", content: { "application/json": { schema: output } } },
      },
    },
  },
  reference: { module: "./index.js", export: handler },
});

/** An open view's or instance's identity: `<fragment>/<view>` or `<fragment>/<view>#<instance>`. */
const identitySchema = { type: "string", minLength: 1, maxLength: 2048 } as const;
const instanceSchema = {
  description: "The instance (of a `multiple` view), e.g. a file's URI.",
  type: "string",
  minLength: 1,
  maxLength: 2048,
} as const;
const inputSchema = { description: "The view's input (JSON), its panel's `input`." } as const;
const titleSchema = { description: "Its tab's title.", type: "string", maxLength: 256 } as const;
const idAnswer = {
  type: "object",
  required: ["id"],
  additionalProperties: false,
  properties: { id: identitySchema },
} as const;

const openViewCommand = viewCommand(
  "open-view",
  "Open a view, or an instance of a multiple view",
  "Opens the view (in its zone unless `zone` says otherwise) and makes it active; an instance already open is activated, its input and title updated when given. Answers its identity.",
  {
    type: "object",
    required: ["view"],
    additionalProperties: false,
    properties: {
      view: { type: "string", pattern: VIEW_IDENTITY_PATTERN },
      instance: instanceSchema,
      input: inputSchema,
      title: titleSchema,
      zone: { enum: ZONE_NAMES },
      side: {
        description:
          "Open it in the centre, in a group split to the right of the others (a preview opened to the side).",
        type: "boolean",
      },
    },
  },
  idAnswer,
  "openView",
);

const closeViewCommand = viewCommand(
  "close-view",
  "Close an open view",
  "Closes the open view or instance `id`, after its close veto (a view asking the user to save, say). Answers whether it closed.",
  {
    type: "object",
    required: ["id"],
    additionalProperties: false,
    properties: { id: identitySchema },
  },
  {
    type: "object",
    required: ["closed"],
    additionalProperties: false,
    properties: { closed: { type: "boolean" } },
  },
  "closeView",
);

const updateViewCommand = viewCommand(
  "update-view",
  "Re-key or retitle an open view",
  "Changes the open view `id` in place (same tab, same place): a new instance (after a rename), a new input, a new title. Answers its identity, new when re-keyed.",
  {
    type: "object",
    required: ["id"],
    additionalProperties: false,
    properties: {
      id: identitySchema,
      instance: instanceSchema,
      input: inputSchema,
      title: titleSchema,
    },
  },
  idAnswer,
  "updateView",
);

const listViewsCommand = viewCommand(
  "list-views",
  "List the open views",
  "The open views and instances, zone by zone, with their input, title and dirty mark, and the active one.",
  { type: "object", additionalProperties: false, properties: {} },
  {
    type: "object",
    required: ["views"],
    additionalProperties: false,
    properties: {
      active: identitySchema,
      views: {
        type: "array",
        items: {
          type: "object",
          required: ["id", "view", "title", "zone", "dirty"],
          additionalProperties: false,
          properties: {
            id: identitySchema,
            view: { type: "string" },
            instance: { type: "string" },
            input: {},
            title: { type: "string" },
            zone: { enum: ZONE_NAMES },
            dirty: { type: "boolean" },
          },
        },
      },
    },
  },
  "listViews",
);

/**
 * `get-context`: the workbench as an agent may see it, on request only (statewalker-root#271). A
 * read tool for agents; it lists the open views something describes (system.agents' `agent-context`).
 */
const getContextCommand = {
  point: "commands",
  data: {
    operation: {
      operationId: "get-context",
      summary: "Describe the open views to an agent",
      "x-chrome": false,
      description:
        "The open views whose fragments describe them to agents (agent-context), with their zone, whether active, their description and the state they report. Nothing else of the workbench.",
      responses: {
        "200": {
          description: "The described open views, zone by zone",
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["views"],
                additionalProperties: false,
                properties: {
                  views: {
                    type: "array",
                    items: {
                      type: "object",
                      required: ["view", "title", "zone", "active"],
                      additionalProperties: false,
                      properties: {
                        view: { type: "string" },
                        title: { type: "string" },
                        zone: { enum: ["center", "left", "right", "bottom"] },
                        active: { type: "boolean" },
                        description: { type: "string" },
                        state: {},
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    exposures: { agent: { action: "read" } },
  },
  reference: { module: "./index.js", export: "getContext" },
};

export const clientAspect = {
  $schema: `${KERNEL_SCHEMAS}/fragment-aspect.v1.schema.json`,
  extensionPoints: {
    [VIEWS_POINT]: {
      description: "Views the workbench shows, each a React component (the lazy reference).",
      schema: viewSchema,
    },
    [LAYOUTS_POINT]: {
      description: "Default layouts: the views each zone opens with, per device mode.",
      schema: layoutSchema,
    },
    [MENUS_POINT]: {
      description:
        "Entries of the menu bar, context menus and submenus, each a command or a submenu.",
      schema: menuSchema,
    },
    [NOTIFICATIONS_POINT]: {
      description: "Notifications fragments raise by identity; the answer is the action picked.",
      schema: notificationSchema,
    },
    [DIALOGS_POINT]: {
      description:
        "Dialogs fragments raise by identity; the answer is the action picked and the text typed.",
      schema: dialogSchema,
    },
    [STATUSBAR_POINT]: {
      description: "Items of the status bar, each a text, optionally running a command.",
      schema: statusItemSchema,
    },
    [ACTIVITYBAR_POINT]: {
      description: "Entries of the activity bar, each opening a view or running a command.",
      schema: activityItemSchema,
    },
  },
  extensions: [
    {
      point: NOTIFICATIONS_POINT,
      data: {
        id: "command-failed",
        title: "{command} failed",
        message: "{error}",
        severity: "error",
      },
    },
    command("open-surface", "Pop a surface out into the workbench's dock", true, "openSurface"),
    command("close-surface", "Take a surface out of the dock", false, "closeSurface"),
    getContextCommand,
    openViewCommand,
    closeViewCommand,
    updateViewCommand,
    listViewsCommand,
    {
      // The Keyboard Shortcuts category of the Settings (system.settings' `settings-categories`
      // point): a searchable, read-only table of the commands and their keybindings.
      point: "settings-categories",
      data: {
        id: "keyboard-shortcuts",
        title: "Keyboard Shortcuts",
        description: "Every command and the keys that run it.",
        icon: "keyboard",
        order: 900,
        keywords: ["keybinding", "shortcut", "key", "chord", "hotkey", "command"],
      },
      reference: { module: "./index.js", export: "KeyboardShortcutsSettings" },
    },
    {
      // The chrome's own texts in French, on system.l10n's `l10n` point (English is inline).
      point: "l10n",
      data: {
        locale: "fr",
        messages: {
          "actions.ok": "OK",
          "activitybar.label": "Barre d'activité",
          "commands.open-surface.title": "Détacher une surface dans le dock",
          "commands.close-surface.title": "Retirer une surface du dock",
          "commands.get-context.title": "Décrire les vues ouvertes à un agent",
          "commands.open-view.title": "Ouvrir une vue",
          "commands.close-view.title": "Fermer une vue",
          "commands.update-view.title": "Modifier une vue ouverte",
          "commands.list-views.title": "Lister les vues ouvertes",
          "tab.close": "Fermer",
          "tab.close-others": "Fermer les autres",
          "tab.close-right": "Fermer à droite",
          "tab.close-all": "Tout fermer",
          "view.more": "Plus d'actions",
          "notifications.command-failed.title": "Échec de {command}",
          "palette.placeholder": "Saisir une commande…",
          "palette.empty": "Aucune commande trouvée.",
          "notification.dismiss": "Fermer",
          "view.actions": "Actions de la vue",
          "view.loading": "Chargement…",
          "view.failed": "La vue {view} a échoué : {error}",
          "view.close": "Fermer {title}",
          "zones.center": "Zone centrale",
          "zones.left": "Zone gauche",
          "zones.right": "Zone droite",
          "zones.bottom": "Zone du bas",
          "zones.left.short": "Gauche",
          "zones.right.short": "Droite",
          "zones.bottom.short": "Bas",
          "zones.close": "Fermer le tiroir",
          "zones.empty": "Aucune vue ici.",
          "phone.tabbar": "Barre d'onglets",
          "phone.views": "Vues",
          "phone.more": "Plus",
          "phone.open": "Ouvrir",
          "phone.empty": "Ouvrir une vue depuis Plus.",
          "settings-categories.keyboard-shortcuts.title": "Raccourcis clavier",
          "settings-categories.keyboard-shortcuts.description":
            "Toutes les commandes et les touches qui les lancent.",
          "shortcuts.search": "Rechercher un raccourci",
          "shortcuts.count": "{shown} sur {total}",
          "shortcuts.command": "Commande",
          "shortcuts.keybinding": "Raccourci",
          "shortcuts.when": "Quand",
          "shortcuts.empty": "Aucun raccourci ne correspond.",
        },
      },
    },
  ],
};

/** The fragment's archive, as the kernel takes it (`createKernel({ core: [...] })`). */
export const systemWorkbenchArchive: FragmentFiles = Object.freeze({
  "fragment.jsonc": `${JSON.stringify(fragmentManifest, null, 2)}\n`,
  "fragment.client.jsonc": `${JSON.stringify(clientAspect, null, 2)}\n`,
});
