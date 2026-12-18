# @statewalker/core.page.browser

The page's runtime without React: how a page reaches its app runtime on each host, the storages it holds and serves to the runtime, its page actions, and the vault's client half.

## Provides

- `platform.ts`: the page's host (`?host=server` or `browser`), runtime and application (`configurePage`), `call` / `rt` / `run` over the runtime's JSON API, `content` (a resource's bytes), `connect` (the view hub's and the storages' sockets). On the browser host its worker is `worker-url.ts`'s `workerUrl`: `cellb-host.js` beside the build, given `?debug=1`, and `?mesh=<file>.json` (the tab's mesh configuration beside the build, system.peers' `./browser`, statewalker-platform#369) only as a plain file name.
- `narrow.ts`: `narrower`, and `platform.ts`'s `narrow(code, params)`: a link to the page's runtime under the page's session token narrowed by one more Biscuit block (core.access `attenuate`), whose `revoke()` revokes it on the runtime; the page gives it to client halves as `ClientContext.narrow` (a sandbox's broker runs its grant with it).
- `storages.ts`: `servePageStorages` (OPFS directories and picked folders, served over `core.app-runtime/page`), `pageStorages` (what this browser can keep), `grantFolder`.
- `page-actions.ts`: `runPageItem`, the page's part of a menu item that uploads or downloads files.
- `vault.ts`: `createVault`, `unlockVault`, `seal`, `unseal`, `vaultAgent`, and `pageVault` with `vaultPrompts` (the password a dialog asks for, or the passkey this browser remembers). A passkey on this device unlocks the vault too: `addPasskey`, `unlockWithPasskey`, `passkeyStore` and `webauthnPrf` (WebAuthn's PRF extension) keep the data key wrapped by the passkey in this browser, never in the profile. The key never leaves the page. It is also the entry `./vault`, which needs only WebCrypto (Node, a CLI).

## Requires

- `@statewalker/core.app-runtime/page` (the storage connection's page end, the API paths), `@statewalker/core.access` (`attenuate`), `@statewalker/core.kernel` (types, base64; `./client`, the `NarrowedLink` type), `@statewalker/core.host.browser` (picked folders' handles), `webrun-files-browser`.
- A browser: `location`, `fetch`, `WebSocket`, WebCrypto, OPFS and the File System Access API where available.

## Use

The renderer, `@statewalker/core.workbench.view-shadcn`, calls `servePageStorages(runtime)` when the page starts, draws `vaultPrompts.current()` as its password dialog, and runs commands with `run(token, args)`.

## Test

`tests/worker-url.test.ts`: the worker URL passes `debug` on, and a mesh configuration only as a file beside the build. `tests/vault.test.ts`: sealing, unsealing, a wrong password, the agent's prompts. `tests/narrow.test.ts`: a narrowed link's token passes the runtime's authorizer for the granted command only, and its revocation is sent under the page's own token. `tests/passkey.test.ts`: a passkey (a fake PRF) unlocks the vault and another does not; the agent offers it and remembers one when asked. `pnpm test`.
