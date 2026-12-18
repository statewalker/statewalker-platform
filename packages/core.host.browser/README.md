# @statewalker/core.host.browser

The browser host: CellB in the page's Dedicated Worker running the application's Worker (`serveBrowserHost`), the `opfs` and `local` files backends (OPFS, and folders the user picked on the page), and `folderHandles`, the picked folders' handles in IndexedDB, shared by the page and the worker.

## Provides

- `.`: `folderHandles`, the store of picked folders' `FileSystemDirectoryHandle`s in IndexedDB, by key.
- `./worker`: `serveBrowserHost({ name, base?, attempts?, scope?, onStart? })`, the whole worker an application's `web/cellb-host.ts` runs: it fetches the application's `worker.js` and `wrangler.json` beside its own URL, gives the Worker the development issuer's keys (and `DEBUG_API` with `?debug=1`), starts it in CellB with its cells in the OPFS pool `<name>` and its files in `<name>-files` (retrying while a reload's previous worker holds the pool), answers the page's requests (`{ id, path, method, body, headers }` → `{ id, status, type, body }`) and relays its connections (`{ connect, kind, token }` with a port, to the runtime's WebSocket). It posts `{ ready: true }`, or `{ failed }` and never throws. `onStart({ fetch, secret })` runs once the Worker answers, before `{ ready: true }`: given its fetch and gateway key, what the tab adds around it (a mesh: system.peers' `./browser`, statewalker-platform#369); a failure there is the host's. `storageOf(name)` gives the pool and files' names.
- `./backends`: importing it registers two files backends: `opfs` (`{ backend: "opfs", root: "notes" }`, a directory under the origin's OPFS root) and `local` (`{ backend: "local", handle: "docs" }`, a folder the user picked, by its key in `folderHandles`), and their watchers: where the browser has a `FileSystemObserver`, a storage is observed recursively and changes made outside the runtime are reported in batches of paths (`/` when the observer lost track); without one, nothing watches and the caller scans.

A worker cannot ask for permission (no user gesture): the page asks when the user picks the folder, and the grant holds for the origin until the page closes. After a reload, `local` fails with "Permission ... not granted" until the user picks or grants the folder again.

## Requires

- `@statewalker/core.app-runtime` (`registerFilesBackend`).
- `@statewalker/webrun-files-browser` (`BrowserFilesApi` over a directory handle).
- For `./worker`: `@statewalker/cellb` (`browserProjectRuntime`), `@sqlite.org/sqlite-wasm`, `@statewalker/core.access` and `@statewalker/webrun-biscuit` (the gateway's key pair).
- A browser or a Dedicated Worker: OPFS, IndexedDB, the File System Access API.

## Use

An application's `web/cellb-host.ts` is `await serveBrowserHost({ name: "<app>" })` from `@statewalker/core.host.browser/worker`, and its `src/hosts/entry-browser.ts` (the Worker it runs) imports `@statewalker/core.host.browser/backends`; the page (`@statewalker/core.page.browser`) and `system.explorer`'s client half use `folderHandles` to keep and grant picked folders.

## Test

`tests/backends.test.ts`: importing `./backends` registers `opfs` and `local`; `local` without a folder handle key is refused. `tests/watchers.test.ts` (OPFS and the observer as fakes): an `opfs` storage observed recursively, its records reported as paths, the observer disconnected on stop; no `FileSystemObserver`, no watcher. `tests/worker.test.ts` (CellB and SQLite as stand-ins, a fake worker scope): the Worker runs under its name's pool with the development keys, `?debug=1`, a request answered, a connection relayed, a failure posted, `onStart` given the Worker's fetch and key before ready (its failure posted). In a real tab: the applications' browser jobs (`<app> (browser)`). `pnpm test`.
