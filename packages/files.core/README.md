# @statewalker/files.core

The files fragment's pure parts, for browsers, workers and Node alike:

```ts
import { editorsFor, freeName, mimeTypeOf, planTransfer, uriOf } from "@statewalker/files.core";

mimeTypeOf("notes.md"); // "text/markdown"
uriOf("/browser/notes/todo.md"); // "file:///browser/notes/todo.md"
freeName("todo.md", new Set(["todo.md"])); // "todo copy.md"
```

- **File URIs** (`file:///<mount>/<path>`): `pathOf`, `uriOf`, `parentOf`, `childOf`, `rebase`, `checkName`.
- **MIME types and editors:** `mimeTypeOf`, `isTextType`, `editorsFor`, and the user's default editors (`parseAssociations`, `associationFor`, `resolveEditors`).
- **Transfers:** which drops are refused, which operations a drop offers, and the steps of a copy or a move under a clash choice (`planTransfer`).
- **File panels:** sort order, breadcrumbs, Go Up.
- **The explorer:** `ExplorerModel`, the explorer's state over a composite FilesApi and its mounts (expanded folders, their listings and errors, the selection, the clipboard, the drop target; `observe`/`getState` and the actions), and `listFolder`. `@statewalker/files.view.react` renders it.
- **Mounts:** the `mount-types` contract (`MountSource`, `MountDescriptor`, `MountSourceFactory`) and the registry that keeps contributed mounts in a composite FilesApi.

Refusals throw `FilesError` with a `key` and `params`. `setFilesErrorText` gives them the text of the interface language; without it they are in English.

The package compiles without the DOM library and without Node's types: it uses no DOM or `node:*` API.

It supersedes `@statewalker/mime.core` (the old shell's MIME slots) and `@statewalker/explorer.core` (statewalker/statewalker-root#622).
