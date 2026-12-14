// The fragment's own files. `fragment.jsonc` and `fragment.client.jsonc` at the package root are
// the same documents as written on disk (a test keeps them equal), so the folder is the fragment
// and the host gets its archive without reading files.
import type { FragmentFiles } from "@statewalker/kernel-legacy.core";

/** The fragment's id (a core fragment: the reserved `system.` prefix). */
export const SYSTEM_SETTINGS_ID = "system.settings";

/** The short id of the point settings schemas are contributed on. */
export const SETTINGS_POINT = "settings";

/** The short id of the point settings categories are contributed on. */
export const SETTINGS_CATEGORIES_POINT = "settings-categories";

/** The menu the activity bar's gear opens (Settings, Keyboard Shortcuts, Color Theme, Language). */
export const SETTINGS_MANAGE_MENU = `${SYSTEM_SETTINGS_ID}/manage`;

/** The categories the core fragments contribute, which the gear's menu opens. */
export const KEYBOARD_SHORTCUTS_CATEGORY = "system.workbench/keyboard-shortcuts";
export const APPEARANCE_CATEGORY = "system.appearance/appearance";
export const LANGUAGE_CATEGORY = "system.l10n/language";

/** The settings view's identity on system.workbench's `views` point. */
export const SETTINGS_VIEW = `${SYSTEM_SETTINGS_ID}/settings`;

/** A setting's key: a letter, then letters, digits, `_`, `-` or `.`; at most 64 characters. */
export const SETTING_KEY_PATTERN = "^[A-Za-z][A-Za-z0-9_.-]*$";

const KERNEL_SCHEMAS = "./node_modules/@statewalker/kernel-legacy.core/schemas";

/** A category's id in its fragment: lowercase letters and digits, inner hyphens. */
export const CATEGORY_ID_PATTERN = "^[a-z][a-z0-9]*(-[a-z0-9]+)*$";

/** A category's identity, `<fragment-id>/<category-id>`. */
export const CATEGORY_REF_PATTERN = "^[a-z][a-z0-9.-]*/[a-z][a-z0-9]*(-[a-z0-9]+)*$";

const text = (maxLength: number) => ({ type: "string", minLength: 1, maxLength }) as const;

/**
 * One setting: a JSON Schema 2020-12 of a string, a number, an integer or a boolean, with the
 * keywords the settings view renders and the model validates (`enum` makes a choice).
 */
export const settingSchema = {
  type: "object",
  required: ["type"],
  additionalProperties: false,
  properties: {
    type: { enum: ["string", "number", "integer", "boolean"] },
    title: { description: "The setting's label in the settings view.", ...text(128) },
    description: { description: "A line under the label.", ...text(512) },
    default: {
      description: "The value while the user has set none.",
      type: ["string", "number", "boolean"],
    },
    enum: {
      description: "The values to choose from.",
      type: "array",
      minItems: 1,
      maxItems: 64,
      uniqueItems: true,
      items: { type: ["string", "number"] },
    },
    minimum: { type: "number" },
    maximum: { type: "number" },
    minLength: { type: "integer", minimum: 0 },
    maxLength: { type: "integer", minimum: 0 },
    pattern: { type: "string", maxLength: 512 },
    hidden: {
      description:
        "Left out of the settings page and the search; the fragment's own view edits it.",
      type: "boolean",
    },
  },
} as const;

/**
 * The data of an extension to `settings`: the contributing fragment's settings page, its title
 * and its settings as a JSON Schema 2020-12 object. One page per fragment (the first extension
 * read wins); its values are the fragment's own, kept in the user's profile.
 */
export const settingsPageSchema = {
  type: "object",
  required: ["schema"],
  additionalProperties: false,
  properties: {
    title: {
      description: "The page's title; the fragment's name by default.",
      ...text(128),
    },
    description: { ...text(512) },
    order: {
      description: "Pages are sorted by order (0 by default), then title.",
      type: "number",
    },
    category: {
      description:
        "The category the page is a section of, `<fragment-id>/<category-id>` (a `settings-categories` contribution); a category of its own by default.",
      type: "string",
      pattern: CATEGORY_REF_PATTERN,
    },
    schema: {
      description: "The settings: a JSON Schema 2020-12 object whose properties are the settings.",
      type: "object",
      required: ["type", "properties"],
      additionalProperties: false,
      properties: {
        $schema: { const: "https://json-schema.org/draft/2020-12/schema" },
        type: { const: "object" },
        properties: {
          type: "object",
          maxProperties: 64,
          propertyNames: { pattern: SETTING_KEY_PATTERN, maxLength: 64 },
          additionalProperties: settingSchema,
        },
      },
    },
  },
} as const;

/**
 * The data of an extension to `settings-categories`: a category of the settings window, its
 * identity `<fragment-id>/<id>`, nested in `parent`, its sections the pages naming it, and, with
 * a reference, a view of its own (a React component the window renders beside the sections).
 */
export const settingsCategorySchema = {
  type: "object",
  required: ["id", "title"],
  additionalProperties: false,
  properties: {
    id: {
      description: "Unique in the fragment; the category's identity is `<fragment-id>/<id>`.",
      type: "string",
      pattern: CATEGORY_ID_PATTERN,
      maxLength: 64,
    },
    title: { description: "The category's title in the settings' tree.", ...text(128) },
    description: { ...text(512) },
    icon: {
      description: "A lucide icon's name, kebab case (`palette`).",
      type: "string",
      pattern: "^[a-z][a-z0-9]*(-[a-z0-9]+)*$",
      maxLength: 64,
    },
    order: {
      description: "Categories are sorted by order (0 by default), then title.",
      type: "number",
    },
    parent: {
      description: "The category it is nested in, `<fragment-id>/<category-id>`.",
      type: "string",
      pattern: CATEGORY_REF_PATTERN,
    },
    keywords: {
      description: "More words a search finds the category by (what its view shows).",
      type: "array",
      maxItems: 32,
      items: text(64),
    },
  },
} as const;

/** An OpenAPI operation of system.settings: input `{ category?, query? }`, answer `{ surface }`. */
const openOperation = (operationId: string, summary: string, withInput: boolean) => ({
  operationId,
  summary,
  ...(withInput
    ? {
        requestBody: {
          content: {
            "application/json": {
              schema: {
                type: "object",
                additionalProperties: false,
                properties: {
                  category: {
                    description: "The category to show, `<fragment-id>/<category-id>`.",
                    type: "string",
                    maxLength: 256,
                  },
                  query: { description: "The search to show.", type: "string", maxLength: 256 },
                },
              },
            },
          },
        },
      }
    : {}),
  responses: {
    200: {
      description: "Where the settings show",
      content: {
        "application/json": {
          schema: {
            type: "object",
            required: ["surface"],
            additionalProperties: false,
            properties: { surface: { enum: ["view", "dialog"] } },
          },
        },
      },
    },
  },
});

const command = (operationId: string, summary: string, handler: string, withInput = false) => ({
  point: "commands",
  data: { operation: openOperation(operationId, summary, withInput) },
  reference: { module: "./index.js", export: handler },
});

const manageEntry = (cmd: string, title: string, order: number, group?: string) => ({
  point: "menus",
  data: {
    menu: SETTINGS_MANAGE_MENU,
    command: `${SYSTEM_SETTINGS_ID}/${cmd}`,
    title,
    order,
    ...(group ? { group } : {}),
  },
});

export const fragmentManifest = {
  $schema: `${KERNEL_SCHEMAS}/fragment.v1.schema.json`,
  id: SYSTEM_SETTINGS_ID,
  version: "0.1.0",
  name: "Settings",
  description:
    "Every fragment's settings in one settings view; the values kept in the user's profile.",
  engines: { platform: "*" },
  aspects: { client: {} },
};

/**
 * The client aspect: the `settings` and `settings-categories` points, the settings view with its
 * activity bar entries, commands, menus and keybinding (on system.workbench's and
 * system.commands' points) and its French texts (on system.l10n's); dormant without them. The
 * view's component and the commands' handlers are the fragment's client module exports, which
 * the host resolves in process.
 */
export const clientAspect = {
  $schema: `${KERNEL_SCHEMAS}/fragment-aspect.v1.schema.json`,
  extensionPoints: {
    [SETTINGS_POINT]: {
      description: "A fragment's settings page: its settings as a JSON Schema, values per device.",
      schema: settingsPageSchema,
    },
    [SETTINGS_CATEGORIES_POINT]: {
      description:
        "A category of the settings window: nested in a parent, its sections the pages naming it, with an optional view of its own.",
      schema: settingsCategorySchema,
    },
  },
  extensions: [
    {
      point: "views",
      data: { id: "settings", icon: "settings", title: "Settings" },
      reference: { module: "./index.js", export: "SettingsView" },
    },
    {
      point: "activitybar",
      data: {
        id: "settings",
        icon: "sliders",
        title: "Settings",
        order: 1000,
        view: SETTINGS_VIEW,
      },
    },
    // The gear at the bottom of the activity bar, Theia's "Manage" menu.
    {
      point: "activitybar",
      data: {
        id: "manage",
        icon: "settings",
        title: "Manage",
        order: 1000,
        position: "bottom",
        menu: SETTINGS_MANAGE_MENU,
      },
    },
    command("open", "Open Settings", "open", true),
    command("open-dialog", "Open Settings (Dialog)", "openDialog", true),
    command("open-keyboard-shortcuts", "Open Keyboard Shortcuts", "openKeyboardShortcuts"),
    command("open-color-theme", "Color Theme", "openColorTheme"),
    command("open-language", "Display Language", "openLanguage"),
    manageEntry("open", "Settings", 0),
    manageEntry("open-keyboard-shortcuts", "Keyboard Shortcuts", 1),
    manageEntry("open-color-theme", "Color Theme", 0, "themes"),
    manageEntry("open-language", "Language", 1, "themes"),
    { point: "keybindings", data: { key: "ctrl+,", command: `${SYSTEM_SETTINGS_ID}/open-dialog` } },
    // The view's and its entry's texts in French (system.l10n's `l10n` point; English is inline).
    {
      point: "l10n",
      data: {
        locale: "fr",
        messages: {
          "views.settings.title": "Paramètres",
          "activitybar.settings.title": "Paramètres",
          "view.empty": "Aucun fragment n'a de paramètres.",
          "view.reset": "Rétablir les valeurs par défaut",
          "view.choose": "Choisir",
          "view.secrets.title": "Secrets",
          "view.secrets.description":
            "Conservés chiffrés dans le coffre, et donnés seulement à la moitié serveur de ce fragment.",
          "view.secrets.locked": "Déverrouillez le coffre pour saisir les secrets.",
          "view.secrets.absent": "Créez le coffre pour saisir les secrets.",
          "view.secrets.corrupt":
            "Le coffre est illisible : les secrets ne peuvent pas être saisis.",
          "view.secrets.set": "Défini",
          "view.secrets.unset": "Non défini",
          "view.secrets.save": "Enregistrer",
          "view.secrets.clear": "Effacer",
          "view.secrets.remove": "Supprimer",
          "view.secrets.remove-member": "Supprimer {name}",
          "view.secrets.no-members": "Aucun défini",
          "activitybar.manage.title": "Gérer",
          "commands.open.title": "Ouvrir les paramètres",
          "menus.system.settings/manage.system.settings/open.title": "Paramètres",
          "menus.system.settings/manage.system.settings/open-keyboard-shortcuts.title":
            "Raccourcis clavier",
          "menus.system.settings/manage.system.settings/open-color-theme.title": "Thème de couleur",
          "menus.system.settings/manage.system.settings/open-language.title": "Langue",
          "commands.open-dialog.title": "Ouvrir les paramètres (fenêtre)",
          "commands.open-keyboard-shortcuts.title": "Raccourcis clavier",
          "commands.open-color-theme.title": "Thème de couleur",
          "commands.open-language.title": "Langue d'affichage",
          "view.search": "Rechercher dans les paramètres",
          "view.categories": "Catégories",
          "view.reset-all": "Tout rétablir",
          "view.reset-setting": "Rétablir la valeur par défaut",
          "view.modified": "Modifié",
          "view.no-results": "Aucun paramètre ne correspond à « {query} ».",
          "view.results": "{count} paramètres trouvés",
          "view.category-failed": "Cette catégorie ne peut pas s'afficher : {reason}",
          "view.loading": "Chargement…",
          "view.title": "Paramètres",
          "view.close": "Fermer",
          "view.open-in-editor": "Ouvrir dans un onglet",
        },
      },
    },
  ],
};

/** The fragment's archive, as the kernel takes it (`createKernel({ core: [...] })`). */
export const systemSettingsArchive: FragmentFiles = Object.freeze({
  "fragment.jsonc": `${JSON.stringify(fragmentManifest, null, 2)}\n`,
  "fragment.client.jsonc": `${JSON.stringify(clientAspect, null, 2)}\n`,
});
