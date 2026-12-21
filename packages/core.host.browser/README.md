# @statewalker/core.host.browser

Runs an application's app runtime inside the browser tab, with no server: CellB in the page's Dedicated Worker runs the application's Worker, its cells and files live in the origin's OPFS, and a Mount can be an OPFS directory or a folder the user picked on the page.

## Provides

- `.`: `folderHandles` (`get`, `keys`, `put`), the picked folders' `FileSystemDirectoryHandle`s in IndexedDB by key, shared by the page and the worker.
- `./worker`: `serveBrowserHost({ name, base?, attempts?, scope?, onStart? })`, the whole worker an application's `web/cellb-host.ts` runs. It fetches the application's `worker.js` and `wrangler.json` beside its own URL, gives the Worker the development issuer's keys (and `DEBUG_API` with `?debug=1`), and starts it in CellB with its cells in the OPFS pool `<name>` and its files in `<name>-files`, retrying every 250 ms while a reload's previous worker still holds the pool. It answers the page's requests (`{ id, path, method, body, headers }` → `{ id, status, type, headers, body }`; a request that throws is a 500 `{ error: { code: "internal", message } }`) and relays its connections (`{ connect, kind, token }` with a port, to the runtime's WebSocket; a refused one closes the port). It posts `{ ready: true }`, or `{ failed }`, and never throws.
- `onStart({ fetch, secret })` runs once the Worker answers, before `{ ready: true }`, with the Worker's fetch and gateway key: what the tab adds around it, such as a mesh (system.peers' `./browser`). A failure there is posted as the host's. `storageOf(name)` gives the pool's and the files' names.
- `./backends`: importing it registers two files backends, `opfs` (`{ backend: "opfs", root: "notes" }`, a directory under the origin's OPFS root) and `local` (`{ backend: "local", handle: "docs" }`, a folder the user picked, by its key in `folderHandles`), and their watchers. Where the browser has a `FileSystemObserver`, a storage is observed recursively and changes made outside the runtime are reported in batches of paths (`/` when the observer lost track); without one nothing watches and the caller scans.

A worker cannot ask for permission (it has no user gesture): the page asks when the user picks the folder, and the grant holds for the origin until the page closes. After a reload, `local` fails with "Permission ... not granted" until the user picks or grants the folder again.

## Requires

- `@statewalker/core.app-runtime`: `registerFilesBackend`, `registerFilesWatcher`.
- `@statewalker/webrun-files-browser`: `BrowserFilesApi` over a directory handle.
- For `./worker`: `@statewalker/cellb` (`browserProjectRuntime`), `@sqlite.org/sqlite-wasm`, `@statewalker/core.app-runtime/access` and `@statewalker/webrun-biscuit` (the gateway's key pair).
- A browser or a Dedicated Worker: OPFS, IndexedDB, the File System Access API.

## Use

```ts
// web/cellb-host.ts: the Dedicated Worker the page starts (?host=browser)
import { serveBrowserHost } from "@statewalker/core.host.browser/worker";

await serveBrowserHost({ name: "files" });
```

```ts
// src/hosts/entry-browser.ts: the application's Worker, which CellB runs
import "@statewalker/core.host.browser/backends";
```

The page (`@statewalker/core.page.browser`) and `system.explorer`'s client half use `folderHandles` to keep and grant picked folders.

## Test

Node with fakes, `pnpm test`:

- `tests/backends.test.ts`: importing `./backends` registers `opfs` and `local`; `local` without a folder handle key is refused.
- `tests/watchers.test.ts` (OPFS and the observer as fakes): an `opfs` storage is observed recursively, its records reported as paths, the observer disconnected on stop; with no `FileSystemObserver`, no watcher.
- `tests/worker.test.ts` (CellB and SQLite as stand-ins, a fake worker scope): a name gives its own pool and files; the Worker runs under that pool with the development keys; `?debug=1`; a request answered with its headers, one that throws a 500 in the error envelope; a refused connection closes the port; a failure is posted; `onStart` gets the Worker's fetch and key before ready, and its failure is posted.

In a real tab: the applications' browser jobs (`<app> (browser)`).

## Layer

<!-- layer:begin (pnpm run docs) -->
**Hosts**, layer 4 of 8: where the runtime runs: Node in process, workerd, Cloudflare and CellB, the browser.

- Builds on: [`core.app-runtime`](../core.app-runtime).
- Used by: [`core.page.browser`](../core.page.browser), [`core.workbench.view-shadcn`](../../packages-react/core.workbench.view-shadcn), [`system.explorer`](../../fragments/system.explorer), [`apps/assistant`](../../apps/assistant), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/file-sync`](../../apps/file-sync), [`apps/files`](../../apps/files), [`apps/notes`](../../apps/notes), [`apps/peershare`](../../apps/peershare), [`apps/processes`](../../apps/processes), [`apps/sandbox`](../../apps/sandbox), [`apps/template`](../../apps/template).
<!-- layer:end -->
