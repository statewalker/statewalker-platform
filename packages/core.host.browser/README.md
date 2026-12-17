# @statewalker/core.host.browser

What a browser host adds (CellB in a Dedicated Worker): the `opfs` and `local` files backends (OPFS, and folders the user picked on the page), and `folderHandles`, the picked folders' handles in IndexedDB, shared by the page and the worker.

## Provides

- `.`: `folderHandles`, the store of picked folders' `FileSystemDirectoryHandle`s in IndexedDB, by key.
- `./backends`: importing it registers two files backends: `opfs` (`{ backend: "opfs", root: "notes" }`, a directory under the origin's OPFS root) and `local` (`{ backend: "local", handle: "docs" }`, a folder the user picked, by its key in `folderHandles`).

A worker cannot ask for permission (no user gesture): the page asks when the user picks the folder, and the grant holds for the origin until the page closes. After a reload, `local` fails with "Permission ... not granted" until the user picks or grants the folder again.

## Requires

- `@statewalker/core.app-runtime` (`registerFilesBackend`).
- `@statewalker/webrun-files-browser` (`BrowserFilesApi` over a directory handle).
- A browser or a Dedicated Worker: OPFS, IndexedDB, the File System Access API.

## Use

An application's `src/hosts/entry-browser.ts` imports `@statewalker/core.host.browser/backends`; the page (`@statewalker/core.page.browser`) and `system.explorer`'s client half use `folderHandles` to keep and grant picked folders.

## Test

`tests/backends.test.ts`: importing `./backends` registers `opfs` and `local`; `local` without a folder handle key is refused. `pnpm test`.
