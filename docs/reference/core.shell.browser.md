---
description: "How the page starts, its address, branding, layouts, languages, the connection and the vault."
---

# core.shell.browser reference

The detail behind [`@statewalker/core.shell.browser`](../../packages/core.shell.browser/README.md).

## How the page starts

1. It reads the address and connects to the runtime, creating it when it does not exist. `onCreate` then runs once.
2. It lends the runtime the storages that only this browser has: its private storage and picked folders.
3. It loads the client halves of the runtime's fragments.
4. It opens the views of the application's `layout` and draws them.
5. `afterStart` runs.

Both hooks get `{ rt, run, hasOpfs, application }`: `run` runs a command, `rt` calls a method of the runtime.

| Address | Meaning |
| --- | --- |
| `?runtime=<user>/<name>` | Another runtime |
| `?app=<id>` | The application for a new runtime |
| `?host=server`, `?host=browser` | Where the runtime is: on the server, or in this tab |
| `?debug=1` | Opens the debug routes of a runtime in this tab |

## Branding

The application's `branding` applies without a build:

| Field | Effect |
| --- | --- |
| `title` | The header and the tab's title |
| `logo` | The mark in the header, one file or `{ light, dark }`. Without it, a mark in the `accent` colour |
| `accent` | The brand's colour, also `--sw-brand-accent` |
| `favicon` | The tab's icon |
| `tokens` | shadcn/ui's theme variables, for light and dark |
| `fonts` | `sans`, `mono` and the stylesheets that load them |
| `runtimeBadge` | `false` hides the runtime's id in the header |

Files are named relative to the page's build, where `web/assets/` is copied as `assets/`. An application may also restyle the page in its own `web/styles.css`.

The page never shows the platform's name. These identifiers keep it, because changing them would lose data or break peers: the header `x-statewalker-peer`, the storage keys `statewalker.layout:…`, the label in the vault's key derivation, and the drag type `application/x-statewalker-files`.

## Layouts

On a desktop and a tablet the views are panels in DockView; on a phone they are a stack of tabs. The arrangement is kept in this browser, separately for each runtime, kind of device and text direction. After a reload, only views that are still open come back.

A view opens in its area: the one the layout names, otherwise the one its component asks for, otherwise `main`. A view in the main area can ask to open beside the editors (`"end"`) or `"below"`.

## Languages and direction

The page's language and direction follow the user's language at once. In a right-to-left language the side areas change sides, and menus and arrow keys follow. DockView's own tab bar stays left to right, because its dragging does not work the other way; each tab's title and each panel's content have the right direction.

## What a component can use

| Name | Does |
| --- | --- |
| `useModel` | Reads a view's data and follows its changes |
| `useT` | Translates a text |
| `runOn` | Runs an action of a view. For a command, use `run` of `./connection` |
| `useContextMenu`, `MenuItem` | Opens a resource's menu |
| `useDrop`, `dragProps`, `DRAG_TYPE` | Drags files between views |
| `useNarrow`, `useCoarse` | Whether the view is small, and whether the pointer is a finger |
| `CopyValue` | Draws a value with its Copy button, as A2UI's `CopyText` does |
| `pageRegistry` | Registers components, from a client half's `activate` |

## What the browser keeps

**View > Settings > Data kept in this browser** shows what the page's address keeps in this browser, grouped by what clearing it costs. It covers every application opened from the same address, because they share the space.

| Part | Where | Once cleared |
| --- | --- | --- |
| Files | Private file system, `pm-…` | Lost |
| Applications that run in the tab | The rest of the private file system | Lost |
| Page settings | `localStorage` | Back to the defaults |
| Other data | IndexedDB and caches: the browser gives only their total size | May be lost |
| Access to picked folders | IndexedDB | The person picks each folder again |
| Vault passkeys | `localStorage` | The vault asks for its password |

The person can ask the browser not to clear this data on its own, and save a copy of the files into a new folder. The copy needs a browser that can pick folders, such as Chrome or Edge. The runtime learns nothing of all this.

## The connection: `./connection`

| Name | Does |
| --- | --- |
| `run(Command, args)` | Runs a command |
| `rt(method, …args)`, `call(kind, name, method, …args)` | Calls a public method of the page's runtime, or of another |
| `content` | Reads and writes a file's bytes |
| `connect(…)` | Opens a WebSocket to the runtime |
| `pageLink` | How the page's connections stand (`connected`, `connecting`, `offline`), and `retry()`. A connection that closes is opened again until it answers |
| `narrow(code, params)` | A link that may do less than the page: its token is narrowed by a rule. `revoke()` ends it. Give one to code you do not trust |
| `servePageStorages`, `pageStorages`, `grantFolder` | The storages of this browser, and the permission for a picked folder |
| `runPageItem` | The part of a menu item that needs a page: choosing files to upload, saving a download, copying to the clipboard |
| `configurePage`, `HOST`, `RUNTIME`, `APPLICATION`, `BASE` | The page's settings. `startPage` calls `configurePage` for you |

A failed command throws a `CommandFailure` with `code` and `data`.

## The vault: `./vault`

A vault has a random key that seals the user's secrets. That key is itself sealed with the user's password. The profile stores the sealed parts; the open key stays in the page's memory.

| Name | Does |
| --- | --- |
| `createVault(password)` | A new vault: `header` to store, `key` to keep in memory |
| `unlockVault(header, password)` | The key, or an error for a wrong password |
| `seal(key, value)`, `unseal(key, sealed)` | Seals and opens a value |
| `addPasskey`, `unlockWithPasskey`, `passkeyStore`, `webauthnPrf` | A passkey of this device that opens the vault too. What it needs is kept in this browser only, so another device still asks for the password |
| `vaultAgent(ask)` | Answers the runtime's requests, asking the person once |
| `pageVault`, `vaultPrompts` | The page's own agent, and the dialogs it opens |

Cryptography: AES-GCM for values, PBKDF2 with SHA-256 for the password, and WebAuthn's PRF extension for passkeys.
