# @statewalker/core.host.browser

Runs an application inside a browser tab, with no server at all. The whole runtime works in a Web Worker of the page, and the data stays in the browser's private storage. The user can also open a folder of their computer and work on the files in it.

## Provides

| Entry | What you use it for |
| --- | --- |
| `./worker` | `serveBrowserHost(options)`: the whole content of the Web Worker that hosts the application. `storageOf(name)` gives the names of its storages, `holdPool` keeps a second tab from opening them |
| `./backends` | Importing it adds two kinds of storage: `opfs`, a directory of the browser's private storage, and `local`, a folder the user picked |
| `.` | `folderHandles`: the picked folders, remembered by name (`get`, `keys`, `put`), shared by the page and the worker. `DirectoryFiles`: a directory handle as a `FilesApi` that lists large folders quickly |

### `serveBrowserHost`

| Option | Meaning |
| --- | --- |
| `name` | The application's name. Its data is in the storages named after it |
| `base` | Where `worker.js` and `wrangler.json` are. By default, beside the worker's own file |
| `attempts` | How often to try again, every 250 ms, while a reloaded page's old worker lets go of the storage. 20 by default |
| `onStart({ fetch, secret })` | Runs once the application answers and before the page is told it is ready. A place to connect the tab to a peer network |
| `scope` | The worker's global scope, for tests |

## Requires

- A browser with a private file system (OPFS), Web Workers and IndexedDB. `local` also needs the File System Access API, which Chromium-based browsers have.
- `@statewalker/cellb` and `@sqlite.org/sqlite-wasm`: Durable Objects and SQLite in a browser.
- `@statewalker/core.host`, `@statewalker/core.sdk`, `@statewalker/webrun-files-browser` and `@statewalker/webrun-biscuit`.

## Use

An application needs two small files. The Web Worker the page starts:

```ts
// web/cellb-host.ts
import { serveBrowserHost } from "@statewalker/core.host.browser/worker";

await serveBrowserHost({ name: "notes" });
```

And the application's Worker, with the browser's storages added:

```ts
// src/hosts/entry-browser.ts
import "@statewalker/core.host.browser/backends";

export * from "./entry-workerd.ts";
export { default } from "./entry-workerd.ts";
```

[`devkit.app.node`](../devkit.app.node/README.md) builds both. Open the page with `?host=browser` to run it this way.

A mount then names one of the storages:

```ts
import { folderHandles } from "@statewalker/core.host.browser";

// a directory of the browser's private storage
const notes = { name: "notes", files: { backend: "opfs", root: "notes" } };

// a folder the user picks, after a click
await folderHandles.put("docs", await showDirectoryPicker({ mode: "readwrite" }));
const docs = { name: "docs", files: { backend: "local", handle: "docs" } };
```

## Architecture

![One application on four hosts: Node and a browser tab with CellB, workerd, and Cloudflare; the catalog, the cells of core.host and the server parts are the same code, and each host brings what runs it and where its data is kept](../../docs/diagrams/core/hosts.svg)

In a browser tab:

```
  page ◄── messages ──► Web Worker: serveBrowserHost
                          └─ CellB: the application's Worker
                               └─ the runtime's Durable Objects
                                    ├─ SQLite in OPFS    <name>
                                    └─ files in OPFS     <name>-files
```

- **The same Worker as on a server.** CellB runs the application's own build. The page speaks to it with messages where it would use HTTP and WebSockets, so the page's code is the same too.
- **One tab at a time.** The database can be open once. A second tab of the same application is told that it is already open in another tab.
- **It never fails silently.** The worker tells the page either that it is ready or why it is not.
- **The page asks for permission.** A worker cannot, because the browser wants a click. The permission for a picked folder lasts until the page is closed; after that, opening the folder fails until the user grants it again.
- **Changes from outside.** Where the browser has `FileSystemObserver`, files changed by other programs are reported as they change. Elsewhere the runtime looks for changes itself.

## Test

`pnpm test`, on Node 24 with stand-ins for the browser's parts:

- **The storages**: what `./backends` adds, a missing folder, listings that ask many files at once (`DirectoryFiles`), and how changes are reported.
- **The worker**: its storages, the development keys, requests, connections, failures, and a second tab.

In real tabs, every application's browser job runs its whole scenario on this host.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Hosts**, layer 3 of 7: where the runtime runs: Node in process, workerd, Cloudflare and CellB, the browser.

- Builds on: [`core.host`](../core.host), [`core.sdk`](../core.sdk).
- Used by: [`core.shell.browser`](../core.shell.browser), [`apps/assistant`](../../apps/assistant), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/file-sync`](../../apps/file-sync), [`apps/files`](../../apps/files), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/notes`](../../apps/notes), [`apps/peershare`](../../apps/peershare), [`apps/processes`](../../apps/processes), [`apps/research`](../../apps/research), [`apps/sandbox`](../../apps/sandbox), [`apps/template`](../../apps/template).
<!-- layer:end -->
