# @statewalker/system.explorer

The file explorer every files application shows: the projects' files as a tree, file panels on a folder, and File Properties, with the menus and keys that run the file commands on what is picked there. It provides the selection that `system.files`' commands act on when they get no `uri`.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`system.explorer/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `show-explorer` | Explorer | read |  |  |
| `drop` | Drop | write |  | `not-found`, `bad-uri`, `storage-unavailable`, `unavailable`, `not-a-folder`, `move-root`, `into-itself`, `cannot-move`, `cannot-copy` |
| `refresh` | Refresh | read |  |  |
| `collapse-all` | Collapse All | read |  |  |
| `reveal` | Reveal in Explorer | read |  | `not-found` |
| `properties` | File Properties | read |  | `not-found` |
| `file-info` | File Properties | read |  | `not-found` |
| `open-panel` | Open in File Panel | read |  | `not-found`, `no-mount` |
| `new-explorer` | New Explorer | read |  | `not-found`, `no-mount` |
| `new-panel` | New File Panel | read |  | `not-found`, `no-mount` |
| `show-panes` | Two File Panes | write |  | `not-found`, `no-mount` |

**View types**

`system.explorer/explorer`, `system.explorer/explorer-window`, `system.explorer/mounts`, `system.explorer/properties`, `system.explorer/panel`, `system.explorer/pane`, `system.explorer/pane-window`

**Menu items and keys**

- File: New File… (`system.files/new-file`, key `Alt+N`); New Folder… (`system.files/new-folder`, key `Alt+Shift+N`); Upload Files… (`system.files/upload`); Download (`system.files/download`); Mount Storage… (`system.files/mount-storage`); New Explorer (`new-explorer`); New File Panel (`new-panel`); Two File Panes (`show-panes`)
- Edit: Cut (`system.files/cut`, key `Ctrl+X`); Copy (`system.files/copy`, key `Ctrl+C`); Paste (`system.files/paste`, key `Ctrl+V`); Duplicate (`system.files/duplicate`, key `Ctrl+D`); Rename… (`system.files/rename`, key `F2`); Delete (`system.files/delete`, key `Delete`); Delete for Good… (`system.files/delete-for-good`, key `Shift+Delete`); Copy Path (`system.files/copy-path`, key `Alt+C`)
- `system.explorer/title`: New File… (`system.files/new-file`); New Folder… (`system.files/new-folder`); Upload Files… (`system.files/upload`); Download (`system.files/download`); Refresh (`refresh`); Collapse All (`collapse-all`)
- `system.explorer/context`: Open (`system.files/open`); Open With… (`system.files/open-with`); New File… (`system.files/new-file`); New Folder… (`system.files/new-folder`); Upload Files… (`system.files/upload`); Download (`system.files/download`); Cut (`system.files/cut`, key `Ctrl+X`); Copy (`system.files/copy`, key `Ctrl+C`); Paste (`system.files/paste`, key `Ctrl+V`); Duplicate (`system.files/duplicate`); Rename… (`system.files/rename`, key `F2`); Delete (`system.files/delete`, key `Delete`); Copy Path (`system.files/copy-path`); Configure Default Editor… (`system.files/configure-default-editor`); Reconnect (`system.files/reconnect`); Configure Storage… (`system.files/configure-mount`); Unmount… (`system.files/unmount`); File Properties (`file-info`); Open in File Panel (`open-panel`); Open in New Explorer (`new-explorer`)
- View: Explorer (`show-explorer`, key `Alt+E`); File Properties (`properties`, key `Alt+Enter`)
- `commands`: Refresh (`refresh`); Collapse All (`collapse-all`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `system.explorer/state` | workspace | any |  |
| `system.files/selection` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `system.explorer/show-hidden` | `false` | Show hidden files (boolean, group `files.explorer`) |
| `system.explorer/folders-first` | `true` | Folders first (boolean, group `files.explorer`) |

**Halves**

- Client half (`../client/client.tsx`): the components `FilesTree`, `FilePanel`, `FileDetails`, `MountsTable`.
- Assets: `new-file.svg`, `new-folder.svg`, `refresh.svg`, `collapse.svg`.

**Requires**

`system.files/project` (adapter), `system.files/content` (adapter), `runtime/views` (adapter), `runtime/settings` (adapter), `system.workbench/api` (adapter), `system.l10n/api` (adapter)
<!-- provides:end -->

- View objects. Each member has a main explorer of their own (the one tree of the workspace's files, `explorer` for the workspace's owner, `explorer:<name>` for another member), and File Properties that follow its selection: what one opens or picks moves nothing for the others. Shared by every connection: more explorers `explorer-<n>` (`NewExplorer`, each rooted at a folder, with its own open folders and selection), file panels `panel-<n>`, the two file panes `pane-1` and `pane-2` (`ShowPanes`), and the mounts `mounts` (shown by the settings dialog in Files › Mounts).
- The explorers and the file panels show one tree: every storage stands at its mount point, inside the folder that holds it (`src/tree.ts`). A folder that only leads to a storage opens like any other. Folders of the top start open, the others closed; a file panel goes up to the top.
- Every folder's row, the toolbar and the context menu have a Mount button, which lists the kinds of storage of `system.files` (`ListStorageTypes`) and shows the form of the one chosen (`MountStorage`), for that folder. A storage's row has Reconnect, and its menu Configure Storage… (`ConfigureMount`) and Unmount…. A storage that does not answer says why in its place, in the words its kind has for it (`StorageType.explain`), with Reconnect and Configure, and the rest of the tree stays.
- What a tab scrolls is its own: an explorer sends every connection its first rows, and a tab's first `scroll` opens that tab's window of the tree, `<explorer>@<client>` (a connection view, `system.explorer/explorer-window`), which only that tab sees and which goes with it. Two tabs scroll the same explorer apart; a window holds at most 1000 rows (webrun-views' convention for long lists).
- `Reveal` selects a file in the explorer last used that holds it (else the main one) and opens its folders; `Drop` asks Copy or Move (or takes `op`) and then copies or moves.
- Dragging a row takes the whole selection it is in, without the mounts. Files and folders of the computer dropped on a folder, on a file (they go beside it) or beside the rows are uploaded, under the names `PlaceFiles` settles; large drops go in several uploads.
- An explorer's tools are one row of icons: a new file, a new folder, the sort order (by name or last change), follow the open file, close all folders, and "…". The "…" menu holds the choice between tree and list, upload, download, refresh, and what other fragments add. The list also has a breadcrumb, sizes and dates.
- The names come first, in the list, the panels and the panes. The columns (size, date, type, then those other fragments add) appear one by one as the list gets wide enough to keep the names whole; the few longest names (one in five at most) take the place of the columns beside them, in their own rows alone (`client/room.ts`). In a row, a sign and a badge's icon always show; the marks, then the words, as the name leaves place. A folder's sort menu offers the hidden columns too.
- File Properties in the context menu (`FileInfo`) shows over the files all there is to know of a file or a folder: its kind, type, size, date, address, storage and editor, then what other fragments know of it.
- Its menus other fragments add items to: the toolbar `TITLE_MENU` (an item with an icon and no group is a button, any other is in the "…" menu) and the rows' context menu `CONTEXT_MENU` (from `@statewalker/system.explorer/api`). The file commands in its menus are `system.files`' own.
- What other fragments know about files (`system.files`' `FileProgress`, `FileStatus`, `FileFields`, `FileMarks`, `FilePreview`, `FileActions`) shows in the tree, the panels and File Properties: a badge for a file's heaviest status, or its sign in its colour, which the name takes too (a click lists them all, each running its command), an icon for each mark, with its text (a click opens a box with its lines, links and buttons), a bar for work that lasts more than half a second, a panel column for a field that asks for one, the fields and the preview in File Properties and File Properties, and the actions in the context menu, for the whole selection, each in the group it names (at the end when it names none, or when it comes more than a fifth of a second after the click). A status or a mark told as `detail` shows in File Properties and File Properties alone. The views are shared between members, so their data hold none of it: the page asks `system.files/info` as its member, for the rows in view, at most four times a second.
- A file panel's "…" menu chooses between rows with their details and thumbnails, and what they are sorted by. Images are scaled down by the browser; other files by the picture a fragment's client half draws of them (`renderer.thumbnail(mime, draw)`, a PDF's first page in `org.statewalker.pdf`). Files are not trusted: only those in sight are read, two at a time, for at most 10 seconds each, and one that gives no picture keeps its icon. Every file has a card of the same size: its picture fills it from the top, or its icon stands in the middle. A picture is kept in the page until its file changes.
- The two file panes stand side by side in the centre. A file opened from one shows over the other, in place of the one opened before, and the keys stay in the list: Enter opens, F4 opens to edit, Ctrl+Enter opens a folder in the opposite pane or a file in one more tab, Escape closes the file, Tab goes across, F5 and F6 copy and move to the opposite folder, as the buttons under the list do. What a pane lists is each connection's own (`<pane>@<client>`, a connection view), kept by its page: a phone does not change the folders of a desktop.
- The adapter `FileSelection` of `system.files`: what the files commands act on without a `uri`.
- Settings in the dialog's groups Files › Explorer (show hidden files, folders first) and Files › Mounts (every storage with Reconnect, Configure and Unmount, and a button for each kind to mount, with the explorer's forms). A storage that does not answer when the list is shown says so and why.
- Every command needs write access to the runtime; a user it is not shared with is refused.
- The client half draws the tree, the panels, the panes and the mounts table, says where the page places them, and opens the explorer once the page runs. A language sidecar may replace any of the toolbar's icons.

## Requires

- `@statewalker/system.files`: its projects, file content, commands and `FileSelection`.
- `@statewalker/system.workbench` (`Settings`, `Workbench`) and `@statewalker/system.l10n` (`L10n`); the runtime's `Views`.
- `@statewalker/core.sdk` (with `./a2ui`); for the client half `@statewalker/core.shell.browser` (its hooks, and `./connection`), `@statewalker/core.ui.view-shadcn` and `@statewalker/webrun-views-react`.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import explorer from "@statewalker/system.explorer";
import { Reveal, ShowExplorer } from "@statewalker/system.explorer/api";
import files from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import { WriteFile } from "@statewalker/system.files/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

const app = await testApplication([l10n, workbench, withServer(files, filesServer), explorer]);
await app.run(WriteFile, { uri: "resource://notes/docs/todo.txt", text: "buy bread" });
await app.run(ShowExplorer); // { surfaceId: "explorer" }
await app.run(Reveal, { uri: "resource://notes/docs/todo.txt" }); // { ok: true }
```

An application includes it by listing `system.explorer` in `Application.fragments`, beside `system.files` (as `apps/files/application.ts` does). Another fragment adds an item to the toolbar's "…" menu with `menu(MyCommand, { menu: TITLE_MENU, title: "…", group: "project" })`.

## Test

- `tests/app.test.ts`, on its own test application (the fragment, `system.files`, `system.workbench`, `system.l10n`), through the edge: the tree shows the mounts and reveals a file selected with its folders open; a file's properties and information; a file panel on a folder; a drop that copies; a stranger refused; two panes with each connection's own folders and selection; a name with `#`, `?` or `%` kept whole; two tabs scroll the same explorer independently, each its own window; a change of what other fragments say reaches the views without listing a folder again.
- `tests/contract.test.ts`: the fragment and its api, its commands under its id, its client half and assets in the package, Copy Path.
- `tests/file-info.test.tsx` (jsdom): a row's heaviest status and the list of all with their commands; nothing asked while no fragment has anything to say; asked again on a change, at most four times a second; work shown once it lasts; a field's column; the actions on the selection; everything in File Properties and File Properties; what a row leaves out when it is narrow.
- `tests/listings.test.ts`: a folder is asked of its storage once, and again only when something in it, or Refresh, changes it; one that is slow to list shows `Loading…` or its entries as last read, and keeps no click waiting.
- `tests/room.test.ts`: which columns a list shows, and those a long name takes the place of.
- `tests/touch.test.ts`: the page's long press on a row (a held finger presses once, a moving finger scrolls, a mouse never presses).
- `tests/mount-backends.test.ts`: a new mount is offered the database first, whatever order the host registered its storages in.
- `tests/files-tree.test.tsx` (jsdom): the tree is the kit's `Tree` in its `focus="tree"` mode, focused itself, each row a kit `TreeItem` with its level, expansion, selection and the cursor (`aria-current`); its keys go to the runtime and the focus stays on the tree; Left and Right swap under `dir="rtl"`; it draws its tab's own window and scrolls it there, and asks the explorer again when that window goes (a reconnect).

The explorer in a whole application runs in `apps/files/tests/explorer.test.ts` and `explorer-nav.test.ts`. On Node, the tree's test in jsdom: `pnpm test`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Core fragments**, layer 5 of 7: the fragments every application runs: files, explorer, workbench, languages, S3, peers.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.chat`](../org.statewalker.chat), [`org.statewalker.collections`](../org.statewalker.collections), [`org.statewalker.folder-sync`](../org.statewalker.folder-sync), [`system.s3`](../system.s3), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/file-sync`](../../apps/file-sync), [`apps/files`](../../apps/files), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/notes`](../../apps/notes), [`apps/peershare`](../../apps/peershare), [`apps/research`](../../apps/research).
<!-- layer:end -->
