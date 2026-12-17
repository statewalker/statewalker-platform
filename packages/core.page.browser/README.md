# @statewalker/core.page.browser

The page's runtime without React: how a page reaches its app runtime on each host, the storages it holds and serves to the runtime, its page actions, and the vault's client half.

## Provides

- `platform.ts`: the page's host (`?host=server` or `browser`), runtime and application (`configurePage`), `call` / `rt` / `run` over the runtime's JSON API, `content` (a resource's bytes), `connect` (the view hub's and the storages' sockets).
- `storages.ts`: `servePageStorages` (OPFS directories and picked folders, served over `core.app-runtime/page`), `pageStorages` (what this browser can keep), `grantFolder`.
- `page-actions.ts`: `runPageItem`, the page's part of a menu item that uploads or downloads files.
- `vault.ts`: `createVault`, `unlockVault`, `seal`, `unseal`, `vaultAgent`, and `pageVault` with `vaultPrompts` (the password a dialog asks for). The key never leaves the page. It is also the entry `./vault`, which needs only WebCrypto (Node, a CLI).

## Requires

- `@statewalker/core.app-runtime/page` (the storage connection's page end, the API paths), `@statewalker/core.kernel` (types, base64), `@statewalker/core.host.browser` (picked folders' handles), `webrun-files-browser`.
- A browser: `location`, `fetch`, `WebSocket`, WebCrypto, OPFS and the File System Access API where available.

## Use

The renderer, `@statewalker/core.workbench.view-shadcn`, calls `servePageStorages(runtime)` when the page starts, draws `vaultPrompts.current()` as its password dialog, and runs commands with `run(token, args)`.

## Test

`tests/vault.test.ts`: sealing, unsealing, a wrong password, the agent's prompts. `pnpm test`.
