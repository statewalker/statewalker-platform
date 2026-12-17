# @statewalker/system.explorer

The explorer core fragment (id `system.explorer`): the projects' files as a tree view object, its menus and keys, and the commands that reveal, refresh and collapse it.

## Provides

- Commands, `system.explorer/<local>`: `show-explorer`, `drop` (asks Copy or Move), `refresh`, `collapse-all`, `new-explorer`, `reveal`, `properties`, `new-panel`, `open-panel`.
- The adapter `FileSelection` of `system.files` (what the files commands act on without a `uri`).
- View objects `explorer` (and `explorer-<n>`), `properties`, `mounts`, `panel-<n>`, of the view types `system.explorer/explorer`, `/properties`, `/mounts`, `/panel`.
- Menus: its toolbar `system.explorer/title` and its rows' context menu `system.explorer/context` (other fragments add items to both), and items in File (New File…, New Folder…, Open File…, Upload Files…, Download, New Explorer, New File Panel, Refresh), Edit (Cut, Copy, Paste, Duplicate, Rename…, Delete, Copy Path) and View (Explorer `Alt+E`, File Properties, Collapse All).
- Settings groups `files.explorer` and `files.mounts` (the mounts table); settings `system.explorer/show-hidden`, `system.explorer/folders-first`.
- Assets: the toolbar's icons (`new-file.svg`, `new-folder.svg`, `refresh.svg`, `collapse.svg`); a sidecar may replace any per language.
- Client half `client/client.tsx`: the React components `FilesTree`, `FilePanel`, `MountsTable`; where the page places its surfaces and what their tabs say; the page items Mount a Local Folder…, Mount Browser Storage, Grant Folder Access Again; and opening the explorer once the page runs.

## Requires

- `@statewalker/system.files` (its commands and `FileSelection`), `@statewalker/system.workbench`, `@statewalker/system.l10n`.
- `@statewalker/core.kernel`, `@statewalker/core.a2ui`; for the client half `@statewalker/core.workbench.view-shadcn`, `@statewalker/core.page.browser`, `@statewalker/core.host.browser` (`folderHandles`), `@statewalker/ui.view.shadcn`, `@statewalker/webrun-views-react`.
- The tokens in its `requires`: `ProjectFiles`, `FileContent`, `Views`, `Settings`, `Workbench`, `L10n`.

## Use

An application lists it in its catalog beside `system.files`; another fragment adds a toolbar item with `menu(MyCommand, { menu: TITLE_MENU, title: "…" })`, `TITLE_MENU` from `@statewalker/system.explorer/api`.

## Test

`tests/contract.test.ts` (the fragment and its api, commands under the fragment, client half and assets in the package, Copy Path) and `tests/touch.test.ts` (long press). The explorer's behaviour runs in `apps/platform-model/test/explorer.test.ts` and `explorer-nav.test.ts`. `pnpm test`.
