# apps/files

## What it is

The files demo of the platform (statewalker/statewalker-root#611): the browser-only Theia prototype (statewalker-shell-theia) rebuilt from fragments. It opens on an Explorer at the left over two storages, the file open in an editor tab at the centre, and the workbench chrome around them: a File and an Edit menu, context menus, dialogs, notifications, an activity bar, a status bar and a settings page. Everything runs in the page; no fragment of this app has a server half.

```
node apps/files/scripts/launch.mjs browser      # http://127.0.0.1:4173/
http://127.0.0.1:4173/?storage=memory           # the same, the browser storage in memory
```

The kernel loads the core fragments, then the app's baseline (`application.json`): the files fragment (`org.statewalker.files`, in `fragments/files/`) and three editors, the text editor, Markdown and the image viewer (`fragments/text-editor/`, `markdown/`, `image-viewer/`). The default layout puts the Explorer in the left zone.

### Storages

The files fragment mounts two storages into one `CompositeFilesApi`, each shown as a root of the Explorer and named by a URI, `file:///<mount>/<path>`:

- `browser`, "Browser Storage": the browser's private storage (OPFS), in the directory `org.statewalker.files`, so files outlive a reload. Where OPFS is missing, or with `?storage=memory`, or with the setting "Browser Storage" set to memory, it is kept in memory instead. On first use it is seeded with a few files (`welcome.md`, notes, a TypeScript file, JSON, an SVG and a generated PNG), and `welcome.md` opens.
- `temp`, "Temporary": memory, emptied by a reload.

### Editors, by manifest data

The files fragment opens two points that other fragments fill with data alone:

- `org.statewalker.files/editors`: `{ id, title, view, mimeTypes, extensions?, priority? }`. `view` is a workbench view (`<fragment>/<view>`, a `multiple` view) opened with one instance per file: `system.workbench/open-view { view, instance: <uri>, input: { uri }, title: <name> }`. `mimeTypes` may end in `/*`. The editors that take a file are ordered by `priority` (0 by default), an exact MIME type or extension before a wildcard, then title; the first is the default, the others are offered by Open With.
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

Without a `uri`, a command acts on the Explorer's selection.

### The Explorer and File Properties as A2UI surfaces

The Explorer view is an A2UI surface of the user's own holding one component the files fragment adds to the catalog, `FilesTree` (props `roots`, events `open` and `move`, which system.a2ui routes to the `open` and `move` commands). The tree itself is ordinary React: folders expand on click, arrows, Home, End and Enter move and open, a double click opens, and a row dragged onto a folder moves there. The view's toolbar (New File, New Folder, Refresh, Collapse All) is not in the surface but in the workbench's `view/title` menu, and the context menu is the workbench's `view/context` menu: on a right click the tree describes the item under the pointer on its panel (`filesItemKind` = `root`, `folder` or `file`, `filesUri`), and the menu entries' `when` pick the commands for it. The same context keys feed the status bar (the storage, the selected path).

File Properties (right zone) is a surface of the basic catalog only (Column, Row, Card, Text, Button) bound to `/file` in its data model, which the view updates as the selection moves; its buttons are surface actions that run `open`, `copy-path` and `reveal`.

### Settings

The "Files" page in system.settings: show hidden files, folders first, confirm delete, and which storage Browser Storage uses (OPFS or memory, read at the next load).

## How to run it

From the repository root, after `pnpm install`:

1. `pnpm --filter @statewalker/files.app... run build` builds the app and the packages it uses into `apps/files/dist/`.
2. `node apps/files/scripts/launch.mjs browser` serves it (`PORT` or `--port` to change the port).
3. `pnpm --filter @statewalker/files.app test` runs the tests (Chromium through Playwright, against `dist/`).

## What the tests show

`tests/files-model.test.ts` (Node) holds the fragment's pure parts: file URIs refuse other schemes and `..`, and follow a moved folder; MIME types come from extensions with contributed types winning; editors are ordered by priority, then exact match; copies get free names; the Explorer sorts folders first and numbers in order.

`tests/files.e2e.test.ts` drives the built app in Chromium, each test in a fresh profile and memory storage:

- The Explorer shows the two mounts and the seed. A double click opens `ideas.md` in a Markdown editor tab and `gradient.png` in the image viewer, each as an instance named by its URI (`list-views`).
- A folder and a file are created through the context menu and its dialogs; F2 renames the file and its tab follows; Copy and Paste twice give `welcome.md` and `welcome copy.md`; a row dragged onto a folder moves the file, its tab following; Delete asks, then removes a folder with its contents, and deleting an open file closes its tab.
- `open` by URI opens and reveals a file, and a missing one is refused with the file named; `write` then `read` round-trip text.
- File Properties shows the selected file (MIME type, the editor it opens in), follows the selection, and its Open button opens the file.
- A fragment installed at run time with only manifest data (a `file-types` entry for `.demo` and an `editors` entry naming the text editor's view) becomes the default editor of `application/x-demo`, and a double click opens the file there.

The editors' own tests sit beside their code (`fragments/*/client/**/*.test.ts`).
