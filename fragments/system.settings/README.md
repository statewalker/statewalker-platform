# system.settings

## What it is

The core fragment that owns settings. It opens the `settings` extension point in its client aspect, on which a fragment declares its settings page: its settings as a JSON Schema 2020-12 object, statically, in its `fragment.client.jsonc`, so the page shows before the fragment's code loads. It keeps the settings model: the page of every enabled fragment, and each fragment's values, kept in the user's profile on the device (system.profile's store), one namespace per fragment, validated against the schema when they are stored and again when they are read back, the schema's defaults applying until the user sets a value. It opens a second point, `settings-categories`, on which fragments contribute the categories the settings are grouped in, each optionally with a React view of its own (statewalker-root#611). Its client half is one Settings surface, shown as a workbench view or as a modal dialog (`ctrl+,`): a search box, a tree of categories and their sections, and a pane rendering each page as a form of shadcn controls, with a modified marker and a reset per setting and a "Reset all" per category. A fragment reads, writes and observes its own values through the client API (`settings.of(<its id>)` in `@statewalker/client.core`). It is a private workspace package, `@statewalker/system.settings`, in two halves: `src/` (React-free, tested in Node at seam 1) and `client/` (the settings view, React).

## Why it exists

ADR `2026-11-20-kernel-and-core-fragments` (statewalker-root) gives the `settings` point and the settings UI to this fragment and the values to system.profile; ADR `2026-11-18-fragment-manifest-and-extension-points` has fragments declare their settings schemas statically. Spec statewalker/statewalker-root#215: each fragment's settings in one settings view (user story 10), kept in the user's profile on the device (user story 30), declared before the fragment's code loads (user story 54), a disabled or removed fragment's settings page gone (user story 20) and its values kept unless it is removed with data (user story 17, ADR `2026-11-20-fragment-lifecycle`).

## How to use

```ts
import {
  createSystemSettings,
  SettingsError,
  SYSTEM_SETTINGS_ID,
  systemSettingsArchive,
} from "@statewalker/system.settings";
import { settingsModule } from "@statewalker/system.settings/client"; // React
import "@statewalker/system.settings/client.css"; // the settings view's prebuilt CSS
```

| Export | Provides |
| --- | --- |
| `systemSettingsArchive`, `SYSTEM_SETTINGS_ID` | The fragment's files (`fragment.jsonc`, `fragment.client.jsonc`), for `createKernel({ core })`. |
| `createSystemSettings({ profile?, l10n?, secrets?, workbench? })` → `{ settings, activate, removeData }` | The model over `profile` (system.profile's store; memory by default), its labels through `l10n` (system.l10n's model; the inline texts without it), the fragments' secrets through `secrets` (system.profile's `secrets`; none shown without it), the workbench the settings view opens in (`SettingsWorkbench`: `open(id)`, optional `setActive(id)`; system.workbench's model fits; without it `open` shows the dialog), the body of the fragment's client activator, and the deletion of a fragment's values for the host's `removeData`. |
| `SettingsSecrets`, `SettingsSecretsState` | What the view needs of the fragments' secrets (system.profile's `FragmentSecrets` fits): `state()`, `observe(listener)`, `of(fragment)` with `put`, `delete` and `names`; `settings.secrets` is the one the host gave. |
| `Settings` | `pages()` (the resolved fragments' pages, by `order`, then title, labelled in the interface language), `page(fragment)`, `of(fragment)`, `text(key, fallback, params?)` (the view's own texts), `textIn(namespace, key, fallback, params?)` (a contributor's texts), `state()` (with `modified`: per fragment, the keys whose stored value differs from the default), `observe(listener)`. |
| `Settings`, categories | `tree()` (the root categories, each with `children` and its `pages`), `categories()` (the same, flat, depth first), `category(id)`, `view(id)` (the category's React component through the host's module resolver, or `undefined`), `categorySecrets(id)` (the `CategorySecrets` its view gets, or `undefined`), `search(query)` (`SettingsMatch[]`: per category, the pages and fields every word of the query matches), `resetCategory(id)` (resets every page of it). |
| `Settings`, surfaces | `open({ category?, query? })` → `"view"` or `"dialog"`, `openDialog(target?)`, `closeDialog()`, `dialog()` and `observeDialog(listener)` (`{ open }`), `revealed()` and `observeReveal(listener)` (the last `SettingsReveal`: `category`, `query`, `seq`). |
| `SettingsCategory`, `SettingsCategoryData`, `SettingsMatch`, `SettingsReveal`, `SettingsDialogState`, `SettingsWorkbench` | A category as the view shows it (`id` `<fragment>/<id>`, `fragment`, `title`, `description`, `icon`, `order`, `parent`, `keywords`, `hasView`, `implicit`, `pages`, `children`), the point's data, a search result, a reveal request, the dialog's state, what the model needs of a workbench. |
| `CategorySecrets` | A category view's secrets: its contributor's scope (`put`, `delete`, `names()`, `state()` with the vault's `status`, `observe(listener)`); never a value, never another fragment's names. Also exported from `./client`. |
| `SettingsL10n` | What the model needs of system.l10n (its `L10n` fits): `text(namespace, key, { fallback })`, `observe(listener)`. |
| `FragmentSettings` (`settings.of(id)`) | `values()`, `get(key)`, `set(key, value)`, `reset(key?)`, `observe(listener)`: one fragment's values. The client API's `settings.of` is this. |
| `SettingsPage`, `SettingsField` (with `enumTitles`, each choice's label), `SettingsState`, `SettingSchema`, `SettingsPageData`, `SettingValue`, `SettingsValues` | A page (fragment, title, description, order, fields), a setting as the view renders it (key, type, title, description, default, enum, schema), the model's state, the point's data. |
| `SettingsStore`, `settingsKey(fragment)`, `SETTINGS_VERSION`, `StoredSettings` | The store the values are kept in; their key, `settings/<fragment-id>`; the stored form, version 1. |
| `SettingsError` | `unknown-fragment` (no page: the fragment declares none, or is not resolved), `unknown-setting` (a key its schema does not declare), `invalid-value` (the schema refuses the value; `reason` says why). |
| `settingsPageSchema`, `settingSchema`, `SETTINGS_POINT`, `SETTINGS_VIEW` | The point's schema (JSON Schema 2020-12), its short id, the view's identity (`system.settings/settings`). |
| `settingsCategorySchema`, `SETTINGS_CATEGORIES_POINT`, `SETTINGS_MANAGE_MENU`, `APPEARANCE_CATEGORY`, `LANGUAGE_CATEGORY`, `KEYBOARD_SHORTCUTS_CATEGORY` | The categories point's schema and short id (`settings-categories`), the gear's menu (`system.settings/manage`), the core categories' ids. |
| `./client`: `SettingsView`, `SettingsDialog`, `settingsModule(settings)`, `SettingsCategoryProps` | The settings view and dialog (React); the fragment's client module bound to the model (the view, the commands' handlers, and the dialog, which it mounts in a root of its own while open), which the host resolves the references (`./index.js`) to; the props a category view gets. |
| `./client.css` | The view's prebuilt CSS, against the shadcn tokens, no preflight. |

## Examples

A fragment declares its settings page in its `fragment.client.jsonc`, with no `requires`:

```jsonc
{
  "point": "settings",
  "data": {
    "title": "Notes",
    "description": "How the notes view shows your notes.",
    "schema": {
      "type": "object",
      "properties": {
        "sort": { "type": "string", "title": "Sort notes by", "enum": ["added", "alphabetical"], "default": "added" },
        "copyButtons": { "type": "boolean", "title": "Show Copy buttons", "default": true }
      }
    }
  }
}
```

Its labels in another language, in a bundle on system.l10n's `l10n` point, under keys derived from the page:

```jsonc
{
  "point": "l10n",
  "data": {
    "locale": "fr",
    "messages": {
      "settings.title": "Bloc-notes",
      "settings.sort.title": "Trier les notes par",
      "settings.sort.enum.alphabetical": "Ordre alphabétique"
    }
  }
}
```

Its view reads and follows its own values through the client API:

```tsx
import { settings } from "@statewalker/client.core";

const own = settings.of("org.statewalker.notes");

function NotesView() {
  const [values, setValues] = useState(() => own.values());
  useEffect(() => own.observe(setValues), []);
  return values.sort === "alphabetical" ? <Sorted /> : <AsAdded />;
}
```

A fragment groups its pages in a category of its own (and names it in its pages: `"category": "org.example.files/editor"`); see Internals, Categories.

The host runs the fragment over the user's profile, resolves its view in process, deletes a fragment's values on "remove with data", and installs it in the client API:

```ts
const profile = createSystemProfile({ storage: localStorage, prefix: "org.example.app:" });
const system = createSystemSettings({
  profile: profile.store,
  l10n: l10n.l10n,
  workbench: workbench.workbench, // the settings command opens the view there
});
const kernel = createKernel({
  platform,
  core: [systemProfileArchive, systemWorkbenchArchive, systemSettingsArchive /* , ... */],
  profile: profile.store,
  removeData: (fragment) => system.removeData(fragment.id),
  resolvers: {
    module: async (ref, { contributor }) =>
      contributor.id === SYSTEM_SETTINGS_ID
        ? settingsModule(system.settings)[ref.export ?? "default"] // cache it: one component
        : importExport(contributor, ref),
  },
  activators: {
    client: (f, context) => (f.id === SYSTEM_SETTINGS_ID ? system.activate(context) : undefined),
  },
});
installClient({ commands: bus, settings: system.settings });
```

The core categories' views are in the core fragments' client modules, which the host resolves their references to:

```ts
const coreModules = {
  [SYSTEM_WORKBENCH_ID]: async () => ({
    ...workbench.module,
    ...(await import("@statewalker/system-legacy.workbench/client")).workbenchSettingsModule(workbench.workbench),
  }),
  [SYSTEM_APPEARANCE_ID]: async () =>
    (await import("@statewalker/system.appearance/client")).appearanceSettingsModule(appearance.appearance),
  [SYSTEM_L10N_ID]: async () =>
    (await import("@statewalker/system-legacy.l10n/client")).l10nSettingsModule(l10n.l10n),
  [SYSTEM_SETTINGS_ID]: async () =>
    (await import("@statewalker/system.settings/client")).settingsModule(system.settings),
};
```

## Internals

**The point.** An extension's data is `{ title?, description?, order?, schema }`. `schema` is a JSON Schema 2020-12 object (`type: "object"`, `properties`, an optional `$schema` naming 2020-12) of at most 64 settings, each key a letter then letters, digits, `_`, `-` or `.` (at most 64), each setting a string, number, integer or boolean with only the keywords the view renders and the model validates: `title`, `description`, `default`, `enum` (a choice), `minimum`, `maximum`, `minLength`, `maxLength`, `pattern`, and `hidden`. Anything else (a nested object, an array, `format`, `$ref`) is refused by the kernel with a reason in `system:extensions:refused:client`, so a page always renders. A setting with `"hidden": true` is stored, read, validated and reset like any other (`settings.of(id)`), but the page, the search and the modified markers leave it out, and "Reset all" and a page's "Reset to defaults" keep its value; a page whose every setting is hidden is no section (its category, with its view, stays). It is for a value the fragment's own category view edits (a list of connections kept as a JSON string). A fragment has one page: the first extension it declares wins. A page lives while its fragment is resolved: disabling or removing the fragment drops it from the view, and re-enabling brings it back with the values kept.

**Values.** A fragment's values are kept under `settings/<fragment-id>` in the profile as `{ "version": 1, "values": { "<key>": <value> } }`, only the values the user set. `set` validates the value against the setting's schema (`@cfworker/json-schema`, draft 2020-12) and refuses with a `SettingsError` before anything is stored; it keeps the stored values the current schema does not declare (an older or newer version's), so an upgrade or rollback of the fragment loses none. Reading validates each stored value again: one the schema refuses (the schema changed, the profile was edited) reads as the default, and is replaced by the next `set`; a default the schema itself refuses is dropped. A stored form that is not version 1 reads as no values and is replaced by the next change. `reset(key)` forgets one value, `reset()` all of them (the key leaves the profile). Observers are called at once, then only when what they watch changed: a fragment's observer when its own values change, never another fragment's.

**Namespaces.** `settings.of(id)` reads and writes only `settings/<id>`, and only the keys `id`'s schema declares, so a key cannot reach another fragment's values. In a page every fragment's code shares one JavaScript realm, so the id a fragment passes is declared, not proven; a sandboxed fragment's client (later) gets one the host binds.

**Removal.** A plain removal keeps the values, so a reinstall finds them; the host's `removeData` (the kernel calls it only for `remove(id, { withData: true })`) calls `removeData(id)`, which deletes `settings/<id>` and nothing else.

**Categories** (statewalker-root#611). A fragment contributes a category on `settings-categories`:

```jsonc
{
  "point": "settings-categories",
  "data": {
    "id": "editor",                 // ^[a-z][a-z0-9]*(-[a-z0-9]+)*$; the category is <fragment>/editor
    "title": "Editor",              // text(1..80)
    "description": "How files are edited.", // optional, text(0..240)
    "icon": "file-text",            // optional: a workbench icon name
    "order": 20,                    // optional integer, default 0: categories sort by order, title, id
    "parent": "org.example.files/files", // optional: another category's <fragment>/<id>
    "keywords": ["tab", "indent"]   // optional, at most 32 words the search also matches
  },
  // Optional: a React component the category shows above its pages (its "view").
  "reference": { "module": "./index.js", "export": "EditorSettings" }
}
```

and a settings page names the category it belongs to with `"category": "<fragment>/<id>"`. A page naming no category, or one no resolved fragment contributes, is a category of its own (its fragment's id, its page's title and order: `implicit`, shown without a header). A category whose parent is missing, or whose parents form a cycle, is a root. A category lives while its contributor is resolved. Its title and description are read in the contributor's namespace under `settings-categories.<id>.title` and `.description`. A category view gets `SettingsCategoryProps`: `category` (`id`, `fragment`, `title`), `search` (the search box's text) `text(key, fallback, params?)` (the contributor's texts in the interface language), and `secrets` when the host gave system.settings its `secrets`: a `CategorySecrets` scoped to the fragment that contributed the category (`settings.categorySecrets(id)`), whatever fragment's code renders it. It sets and clears only the names that fragment declares on system.profile's `secrets` point (its families' members included; another name throws system.profile's `SecretsError`), lists the names that have a value (`names()`, which throws while the vault is not unlocked), and tells the vault's status (`state()`, `observe(listener)`, called again after every change of the secrets); it has no way to read a value. A view keeping a list of connections writes each one's settings and its vault entry through it:

```tsx
export function ConnectionsView({ secrets, text }: SettingsCategoryProps) {
  const [names, setNames] = useState<string[]>([]);
  useEffect(
    () =>
      secrets?.observe(({ status }) => {
        if (status === "unlocked") void secrets.names().then(setNames);
        else setNames([]);
      }),
    [secrets],
  );
  const save = (id: string, json: string) => secrets?.put(`S3_CONNECTION_${id}`, json);
  // ...
}
``` The host resolves it through its module resolver, as any reference; one that fails to load shows `view.category-failed` in its place.

The core categories: Appearance (`system.appearance/appearance`, order 800: the light/dark/system mode, the brand, the theme), Language (`system.l10n/language`, 810: the interface language) and Keyboard Shortcuts (`system.workbench/keyboard-shortcuts`, 900: every command the palette offers with its keybinding, `when` and fragment, searchable, read-only). Their views live in their fragments' client halves (`appearanceSettingsModule`, `l10nSettingsModule`, `workbenchSettingsModule`), which the host resolves their references to.

**Commands.** On system.commands' `commands` point, each answering `{ surface: "view" | "dialog" }`:

| Command | Input | Does |
| --- | --- | --- |
| `system.settings/open` | optional `{ category?, query? }` | Opens the settings view in the workbench (the dialog without one), revealing the category and filling the search. |
| `system.settings/open-dialog` | optional `{ category?, query? }` | Opens the settings dialog. Keybinding `ctrl+,`. |
| `system.settings/open-keyboard-shortcuts` | none | `open` at `system.workbench/keyboard-shortcuts`. |
| `system.settings/open-color-theme` | none | `open` at `system.appearance/appearance`. |
| `system.settings/open-language` | none | `open` at `system.l10n/language`. |

**The gear.** The activity bar's "Manage" entry (icon `settings`, at the bottom: system.workbench's `position` and `menu`) opens the `system.settings/manage` menu: Settings, Keyboard Shortcuts, then Color Theme and Language. The "Settings" entry above it still opens the view.

**The surface.** One component, shown as the view (`system.settings/settings`, in the centre zone) or the dialog (`data-testid="settings-dialog"`). On top the search box (`settings-search`): every word must match a category's title, description or keywords, or a page's title or description, or a setting's title, description, key or choice labels; the tree and the pane then show only what matches, with the count. On the left the tree (`settings-tree`): the categories, then each one's sections (its pages); a click scrolls the pane there, and scrolling the pane selects the category in view. On the right the pane (`settings-pane`): every category in order (Theia's single scrolling list), its header with "Reset all" (`settings-reset-all`) and its view, then its pages as cards (`settings-page`, `data-fragment`), then the secrets. A setting whose value differs from its default shows a marker (`setting-modified`) and a reset button (`setting-reset`).

**The view.** Each page is a card; an `enum` is a shadcn `Select` (labels are the values), a boolean a checkbox, a string a text field, a number or integer a number field. A value is stored as it changes; one the schema refuses stays in the field with the reason under it (`role="alert"`) and is not stored. "Reset to defaults" resets the page. Labels come from the model, in the interface language (below).

**Secrets** (statewalker-root#265). With `secrets` wired, the view shows, after the pages, one card per resolved fragment that declares secrets on system.profile's `secrets` point: each secret's title and description, whether a value is set, a password field with Save, and Clear once set. A family (`"family": true`, every name `<NAME>_<SUFFIX>`) shows its title and description and the list of its members that have a value (`secret-member`, `data-name`), each with Remove (`view.secrets.remove`), or `view.secrets.no-members`: its members are added by the fragment's own view (through its category view's `secrets`), never typed here. A saved value goes to the vault under the fragment's namespace and the field is emptied: the view never shows a value. While the vault is locked, absent or unreadable the fields are disabled and the card says what to do (`view.secrets.locked`, `view.secrets.absent`, `view.secrets.corrupt`). The values are system.profile's, not the profile store's: `removeData` here leaves them to system.profile's own.

**Labels.** With system.l10n wired (`createSystemSettings({ l10n })`), every label of a page is read in the contributor's namespace under a key derived from the contribution, its inline text the default language's fallback, as system.workbench does for its points: `settings.title` and `settings.description` (the page's `title`, else the fragment's id, and `description`), `settings.<key>.title` and `settings.<key>.description` (a setting's `title`, else its key, and `description`), and `settings.<key>.enum.<value>` (a choice's label, else the value itself). The owner's bundles come first; a language pack fills only what the owner leaves untranslated (system.l10n's resolution). Values are never translated: they are stored as the schema declares them. The view's own texts are system.settings' keys `view.empty`, `view.reset`, `view.choose`, `view.search`, `view.categories`, `view.reset-all`, `view.reset-setting`, `view.modified`, `view.no-results`, `view.results`, `view.category-failed`, `view.loading`, `view.title`, `view.close`, `view.open-in-editor`, the `view.secrets.*` texts (`view.secrets.remove`, `view.secrets.remove-member` and `view.secrets.no-members` for families), the commands' `commands.<id>.title`, the gear's `activitybar.manage.title`, and its tab and activity bar entry the workbench's `views.settings.title` and `activitybar.settings.title`, all with a French bundle in this fragment's `fragment.client.jsonc`. The model's observers are told of every language change, so the view re-renders in the new language at once.

### Dependencies

- `@statewalker/kernel-legacy.core`: the activation context, the archive type.
- `@cfworker/json-schema`: validating values against the settings' schemas.
- system.l10n, through the structural `SettingsL10n` (no package dependency).
- `@statewalker/ui.view.shadcn` (client half): the view's and the dialog's controls; React and react-dom are peers (the dialog mounts its own root).
- system.workbench, through the structural `SettingsWorkbench` (no package dependency).

## License

MIT. See [LICENSE](../../LICENSE).
