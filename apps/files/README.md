# apps/files

## What it is

The files demo of the platform (statewalker/statewalker-root#611): the browser-only Theia prototype (statewalker-shell-theia) rebuilt from fragments. It opens on an Explorer at the left over two storages, the file open in an editor tab at the centre, and the workbench chrome around them: a File and an Edit menu, context menus, dialogs, notifications, an activity bar, a status bar and a settings page. Everything runs in the page; no fragment of this app has a server half.

```
node apps/files/scripts/launch.mjs browser      # http://127.0.0.1:4173/
http://127.0.0.1:4173/?storage=memory           # the same, the browser storage in memory
```

The kernel loads the core fragments, then the app's baseline (`application.json`): the files fragment (`org.statewalker.files`, in `fragments/files/`) and four editors, the text editor, Markdown, PortableText and the image viewer (`fragments/text-editor/`, `markdown/`, `portable-text/`, `image-viewer/`). The default layout puts the Explorer in the left zone.

### Storages

The files fragment mounts two storages into one `CompositeFilesApi`, each shown as a root of the Explorer and named by a URI, `file:///<mount>/<path>`:

- `browser`, "Browser Storage": the browser's private storage (OPFS), in the directory `org.statewalker.files`, so files outlive a reload. Where OPFS is missing, or with `?storage=memory`, or with the setting "Browser Storage" set to memory, it is kept in memory instead. On first use it is seeded with a few files (`welcome.md`, notes, a TypeScript file, JSON, an SVG and a generated PNG), and `welcome.md` opens.
- `temp`, "Temporary": memory, emptied by a reload.

Other fragments mount more storages beside these two (see Mount types).

### Mount types

Other fragments add storages through the files fragment's point `org.statewalker.files/mount-types`: `{ id, title, description?, icon? }` with a `reference` (`{ module, export }`) to a mount source factory. The factory is called once with `{ fragment }` (the contributor's id) and returns a `MountSource`; the types are in `fragments/files/client/mount-types.ts`, which a contributor imports by path for its types only (no runtime import across fragments):

```ts
interface MountSource {
  mounts(): Promise<readonly MountDescriptor[]> | readonly MountDescriptor[]; // read again after each onChange
  onChange(listener: () => void): () => void;
  dispose?(): void; // called when the mount type goes
}
interface MountDescriptor {
  id: string;            // the URI segment, file:///<id>/…: ^[a-z][a-z0-9-]{0,62}$
  title: string;         // the root's label, already in the interface language
  icon?: string;         // cloud, database, server, hard-drive, memory-stick, folder
  status: "ready" | "unavailable";
  reason?: string;       // why unavailable, shown under the root
  files?: FilesApi;      // when ready
  backend?: string;      // shown in File Properties (s3)
}
```

The files fragment observes the point from its start, resolves each new extension's reference, and keeps the mounts in step (`fragments/files/client/mounts.ts`, `MountRegistry`): after each `onChange` it reads the source's mounts again and rebuilds its composite FilesApi from the built-in mounts and the ready contributed ones (the composite cannot unmount), so mounts appear, change and disappear while the app runs. A mount whose id is not a mount id, or is taken by a built-in mount (`browser`, `temp`) or an earlier mount, is refused with a console warning; a source that fails to resolve or to list leaves the others working. When the mount type's fragment is disabled or removed, its source is disposed and its mounts go.

In the Explorer each mount is a root with its icon, after Browser Storage and Temporary. An unavailable mount is greyed, cannot be expanded or dropped on, and shows its reason as a row under it and as its tooltip; the commands on paths inside it fail with `<mount> is unavailable: <reason>`, and a file panel on it shows that message. File Properties shows the mount's backend. Everything else works across mounts as within one: Open and Open With, New File and New Folder, Rename, Delete, Duplicate, Copy/Cut/Paste, drag and drop, `copy-to` and `move-to`; a copy or move between two mounts streams each file's chunks from one FilesApi into the other (a move is a copy, then a removal of the source). A URI of a contributed mount not known yet (a tab restored at start) waits a few seconds for the mount types to resolve.

### Editors, by manifest data

The files fragment opens two points that other fragments fill with data alone:

- `org.statewalker.files/editors`: `{ id, title, view, mimeTypes, extensions?, priority? }`. `view` is a workbench view (`<fragment>/<view>`, a `multiple` view) opened with one instance per file: `system.workbench/open-view { view, instance: <uri>, input: { uri }, title: <name> }`. `mimeTypes` may end in `/*`. The editors that take a file are ordered by `priority` (0 by default), an exact MIME type or extension before a wildcard, then title; the first is the default unless the user's settings pick another (see Default editors), the others are offered by Open With.
- `org.statewalker.files/file-types`: `{ mimeType, extensions?, filenames?, title?, binary? }`, names to MIME types beside the built-ins (Markdown, text, TypeScript, JavaScript, JSON, CSS, HTML, SVG, PNG, JPEG, GIF, WebP, PDF); a later contribution wins.

An editor reads and writes its file through the files commands (`read`, `write`), so it needs nothing of the storage. A fragment with no code at all, only a `file-types` entry and an `editors` entry naming another fragment's view, makes files of its type open in that view: the tests install one.

### Commands

Each is `org.statewalker.files/<id>`; those with no required input appear in the menus, the palette and keybindings.

| Command | What it does |
| --- | --- |
| `open { uri?, editor? }` | Open a file in its default editor (or the one named) and reveal it; a folder is revealed and expanded |
| `open-with { uri? }` | Pick one of the file's editors in a dialog |
| `open-file` | Ask for a path or URI and open it |
| `read { uri, encoding? }` → `{ text \| base64, mimeType, size, mtime }` | Read a file |
| `write { uri, text \| base64 }` | Write a file, creating its folders |
| `stat { uri }` → entry with `exists`, or `{ uri, exists: false }` | What is at a URI |
| `list { uri }` → `{ entries }` | A folder's entries (`file:///` lists the mounts) |
| `mime-type { uri }`, `editors-for { uri }` | A name's MIME type; the editors that take it |
| `new-file`, `new-folder { uri?, name? }` | Create in the folder `uri` (or the selection's), asking the name in a dialog; a new file opens |
| `rename { uri?, name? }`, `move { from, to }` | Rename; move (into a folder when `to` is one). Open tabs follow (`update-view`) |
| `delete { uri?, confirm? }` | Delete after a dialog (setting "Confirm delete"); its open tabs close |
| `copy`, `cut`, `paste`, `duplicate` (each `{ uri? }`) | The explorer's clipboard; a paste takes a free name (`a copy.md`) |
| `refresh`, `collapse-all`, `reveal { uri }`, `show-explorer` | The Explorer |
| `copy-path`, `properties` | Copy the URI; show the File Properties view |
| `copy-to`, `move-to { from: string[], to }` | Copy or move entries into the folder `to`; a name clash asks Replace, Keep Both or Skip (dialog `clash`); a move follows open tabs and panels; a folder is never put inside itself |
| `new-panel { uri? }`, `open-panel { uri? }` | Open a file panel on `uri` (or the first storage; the selection's folder), beside the others when one is open |
| `configure-default-editor { uri?, editor? }` | Make an editor the default of the file's kind: `editor.markdown` for Markdown, else an `editor.associations` entry (`*.ext=<id>`) |

Without a `uri`, a command acts on the selection of the view last used: the Explorer, or a file panel once it is clicked, focused or brought to the front. `delete`, `copy`, `cut` and `paste` take a panel's whole selection.

### File panels

`org.statewalker.files/panel` is a `multiple` centre view, one instance per panel (`panel-<n>`), its folder and sort kept in its input through `update-view` (`{ uri, sort }`), so panels come back after a reload. "New File Panel" (File menu, a panel's toolbar) and "Open in File Panel" (a folder's or a storage's context menu) open one; a second opens beside the first (`side: true`).

A panel is a Midnight-Commander-style list: a breadcrumb whose segments navigate and whose ▾ lists the sibling folders (the storages at the root), columns Name, Size, Modified and Type sorted by a click on their header (folders stay first), a `..` row, a double click or Enter to open a file or enter a folder, Backspace to go up, Ctrl/Shift-click and Ctrl+A to select several, arrows, Home, End and Page keys. Its context menu is the workbench's `view/context` (`filesItemKind` = `file`, `folder` or `panel`), the status bar shows `n items` / `k of n selected`, and a folder deleted under it falls back to the nearest one left.

### Drag and drop

Entries drag between the Explorer and panels (a payload of type `application/x-statewalker-files`, URIs one per line, with `text/uri-list` and `text/plain` copies). Dropping onto a folder row, a panel's empty area (its folder), `..` or a breadcrumb segment asks Copy or Move (dialog `drop`; only Copy within the sources' own folder; the last choice, or Ctrl/Alt for copy and Shift for move, comes first), then `copy-to` or `move-to` does the work. Dropping a file onto the editor area opens it, a folder opens in a panel.

### Default editors

Open With marks the default editor and ends with "Configure Default Editor for '*.md'…". `open` and Open With pick the default as follows: the `editor.associations` entry for the file (a name glob such as `*.md`, else a MIME type such as `image/*`), else for Markdown `editor.markdown`, else the editors' priorities. An entry naming an editor that is missing or does not take the file is passed over.

### The Explorer and File Properties as A2UI surfaces

The Explorer view is an A2UI surface of the user's own holding one component the files fragment adds to the catalog, `FilesTree` (props `roots`, event `open`, which system.a2ui routes to the `open` command). The tree itself is ordinary React: folders expand on click, arrows, Home, End and Enter move and open, a double click opens, and rows drag as described under Drag and drop. The view's toolbar (New File, New Folder, Refresh, Collapse All) is not in the surface but in the workbench's `view/title` menu, and the context menu is the workbench's `view/context` menu: on a right click the tree describes the item under the pointer on its panel (`filesItemKind` = `root`, `folder` or `file`, `filesUri`), and the menu entries' `when` pick the commands for it. The same context keys feed the status bar (the storage, the selected path).

File Properties (right zone) is a surface of the basic catalog only (Column, Row, Card, Text, Button) bound to `/file` in its data model, which the view updates as the selection moves; its buttons are surface actions that run `open`, `copy-path` and `reveal`.

### Settings

The "Files" page in system.settings: show hidden files, folders first, confirm delete, which storage Browser Storage uses (OPFS or memory, read at the next load), the default editor for Markdown (`editor.markdown`: Markdown Editor, Rich Text (PortableText), Text Editor or Markdown Preview) and the editor associations (`editor.associations`, `*.md=portable-text, image/*=image`).

### Languages

Every text of the five fragments exists in English, French, German and Russian: commands (titles and descriptions), menus, views, dialogs (titles, messages, inputs, choices, buttons), notifications, the status bar, the settings page and its choices, and what the React code shows (the Explorer, the file panels, File Properties, the editors, the PortableText toolbar, CodeMirror's search panel). The texts are system.l10n bundles in each `fragment.client.jsonc` (`l10n` point): the manifest's inline English is the fallback, and the keys are the ones system.workbench and system.settings derive (`commands.<command-id>.title`, `menus.<menu>.<command>.title`, `dialogs.<id>.message`, `settings.<key>.title`, `settings-categories.<id>.title`, ...); the client code reads its own keys through `translator`/`l10n.text` with the English text beside each call (`files/client/i18n.ts`, `text-editor/client/editor/i18n.ts`). Counted texts use `Intl.PluralRules` (`items.one`, `.few`, `.many`, `.other`); sizes, dates, zoom and lists go through `Intl` in the interface language.

The language is the browser's at the first start. The status bar's language item (right) and View > Display Language… (`choose-language`) list every language the bundles cover; the one picked applies at once, without a reload, and is remembered in the profile (`l10n/locale`) for the next start. `?lang=fr` in the address asks for a language for that load. The settings window's Language category (system.l10n) switches it too.

The settings window shows the fragment's pages under two categories it contributes (`settings-categories`): Files (the Files page) and Editor.

## How to run it

From the repository root, after `pnpm install`:

1. `pnpm --filter @statewalker/files.app... run build` builds the app and the packages it uses into `apps/files/dist/`.
2. `node apps/files/scripts/launch.mjs browser` serves it (`PORT` or `--port` to change the port).
3. `pnpm --filter @statewalker/files.app test` runs the tests (Chromium through Playwright, against `dist/`).

## What the tests show

`tests/files-model.test.ts` (Node) holds the fragment's pure parts: file URIs refuse other schemes and `..`, and follow a moved folder; MIME types come from extensions with contributed types winning; editors are ordered by priority, then exact match; copies get free names; the Explorer sorts folders first and numbers in order.

`tests/files-panels-model.test.ts` (Node): a panel's order and breadcrumb, a drop's options and its transfer plan (replace, keep both, skip; a copy into its own folder under a free name; a folder never into itself), and how associations and `editor.markdown` pick the default editor.

`tests/files.e2e.test.ts` drives the built app in Chromium, each test in a fresh profile and memory storage:

- The Explorer shows the two mounts and the seed. A double click opens `ideas.md` in a Markdown editor tab and `gradient.png` in the image viewer, each as an instance named by its URI (`list-views`).
- A folder and a file are created through the context menu and its dialogs; F2 renames the file and its tab follows; Copy and Paste twice give `welcome.md` and `welcome copy.md`; a row dragged onto a folder and answered Move moves the file, its tab following; Delete asks, then removes a folder with its contents, and deleting an open file closes its tab.
- `open` by URI opens and reveals a file, and a missing one is refused with the file named; `write` then `read` round-trip text.
- File Properties shows the selected file (MIME type, the editor it opens in), follows the selection, and its Open button opens the file.
- A fragment installed at run time with only manifest data (a `file-types` entry for `.demo` and an `editors` entry naming the text editor's view) becomes the default editor of `application/x-demo`, and a double click opens the file there.

`tests/files-panels.e2e.test.ts`:

- Panels: New File Panel opens one, navigation by double click, breadcrumb and `..`, sorting by Size, multi-select, keys, a file opened from a panel; two panels come back after a reload on their folders. The panel's context menu creates and renames.
- Drag and drop: Copy from the Explorer into a panel; Move from panel to panel with a clash answered Keep Both (the open tab follows to `welcome copy.md`); drops onto a folder row and a breadcrumb segment; a file dropped onto the editor area opens.
- `copy-to` and `move-to`: Skip and Replace, and the refusal of a folder into itself.
- Open With marks the default; Configure Default Editor makes the Text Editor the default of `*.md`; in Settings, `editor.markdown` set to Markdown Preview opens the preview, and `*.md=text` in the associations wins over it.

`tests/files-mounts.test.ts` (Node): the mount registry builds each source with its contributor's context and follows it (appear, unavailable, disappear), disposes a source whose extension goes, refuses bad, reserved and clashing ids with a warning (the first mount winning), keeps the other mount types when one fails, and the composite copies and moves files and folders between two FilesApis.

`tests/files-mount-types.e2e.test.ts`: a test-only fragment installed at run time (its client module served by the test) contributes a mount type over a small in-memory FilesApi. Its mount appears as a root with its icon, a second one appears and goes, a clash with `browser` is refused, an unavailable mount is greyed with its reason and no children and refuses `list` and `write`, it comes back, and it disappears when the fragment is disabled. Through the commands, the clipboard and drag and drop: write and read, a new folder, `copy-to` of a file and a folder from Browser Storage and back, `move-to` to Temporary and back (an open tab following), rename, duplicate, delete, paste into the mount, a drop answered Move and one answered Copy; File Properties names the backend.

`tests/l10n-bundles.test.ts` (Node): each fragment's French, German and Russian bundles hold exactly the English keys (`tests/l10n-keys.ts` derives them from the manifest, plus the `en` bundle's), with the same placeholders; sizes and zoom formatted in French and German.

`tests/files-l10n.e2e.test.ts`: French picked from the status bar's language item switches the running app (mounts, the Explorer's context menu, the New Folder dialog, the settings window's Files and Editor categories and the Files page, the PortableText toolbar); `?lang=de` starts in German (context menu, the Copy or Move dialog of a drop, settings, toolbar); `?lang=ru` shows the PortableText toolbar, its style list and the word count in Russian; a language switched without `?lang=` is kept after a reload. `L10N_SHOTS=<dir>` saves screenshots of these.

The editors' own tests sit beside their code (`fragments/*/client/**/*.test.ts`).
