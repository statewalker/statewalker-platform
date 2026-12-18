# @statewalker/core.page.browser

What a page needs to work with its app runtime, without React: it reaches the runtime on either host (a server, or CellB in the tab), runs commands, serves the storages only the page holds, handles menu items that upload, download or copy, and keeps the vault's key in the page. The renderer `@statewalker/core.workbench.view-shadcn` and fragments' client halves build on it.

## Provides

- The page and its runtime (`platform.ts`): the host (`HOST`, `?host=server` or `browser`), `RUNTIME`, `APPLICATION`, `BASE` and `configurePage`; `call`, `rt` and `run(token, args)` over the runtime's JSON API; `content` (a resource's bytes); `connect` (the view hub's and the storages' sockets). On the browser host the page starts `cellb-host.js` beside the build, passing on `?debug=1`, and `?mesh=<file>.json` (the tab's mesh configuration, system.peers' `./browser`) only as a plain file name.
- `narrow(code, params)` (and `narrower`): a link to the page's runtime under the page's session token narrowed by one more Biscuit block (core.access `attenuate`), whose `revoke()` revokes it on the runtime. The page gives it to client halves as `ClientContext.narrow`; a sandbox's broker runs its grant with it.
- Storages: `servePageStorages(runtime)` (OPFS directories and picked folders, served over `core.app-runtime/page`), `pageStorages` (what this browser can keep), `grantFolder(handle)`.
- `runPageItem(item, uri?)`: the page's part of a menu item that needs a page. "upload" picks files in the click and passes them to the item's command as base64; "download" saves the `{ name, base64 }` the command answers; "copy" writes the text it answers (`text`, else `uri`) to the clipboard. An error becomes a notification.
- The vault's client half: `createVault`, `unlockVault`, `seal`, `unseal`, `vaultAgent`, and `pageVault` with `vaultPrompts` (the password a dialog asks for, or the passkey this browser remembers). A passkey on this device unlocks the vault too: `addPasskey`, `unlockWithPasskey`, `passkeyStore` and `webauthnPrf` (WebAuthn's PRF extension) keep the data key wrapped by the passkey in this browser, never in the profile. The key never leaves the page.
- `./vault`: the vault alone, which needs only WebCrypto (Node, a CLI).

## Requires

- `@statewalker/core.app-runtime/page` (the storage connection's page end, the API paths), `@statewalker/core.access` (`attenuate`), `@statewalker/core.kernel` (types, base64; `./client`'s `NarrowedLink`), `@statewalker/core.host.browser` (picked folders' handles), `@statewalker/webrun-files` and `webrun-files-browser`.
- A browser: `location`, `fetch`, `WebSocket`, WebCrypto, OPFS and the File System Access API where available.

## Use

```ts
import { createVault, seal, unlockVault, unseal } from "@statewalker/core.page.browser/vault";

const { header, key } = await createVault("open sesame");
const sealed = await seal(key, { secret: "s3-key" });
await unseal(await unlockVault(header, "open sesame"), sealed); // { secret: "s3-key" }
```

In the page, the renderer calls `configurePage(...)`, then `servePageStorages(RUNTIME)` when the page starts, draws `vaultPrompts.current()` as its password dialog, and runs commands with `run(token, args)`, as `system.explorer`'s client half does.

## Test

Node with fakes, `pnpm test`:

- `tests/worker-url.test.ts`: the worker is `cellb-host.js` beside the build, `debug` passes on, and a mesh configuration only as a `.json` file beside the build.
- `tests/vault.test.ts`: a sealed value unseals with the vault's password and not another; the agent creates the vault on the first seal and asks once.
- `tests/passkey.test.ts`: a passkey (a fake PRF) unlocks the vault and another device's does not; the agent offers the passkey this browser remembers, and remembers one when asked.
- `tests/narrow.test.ts`: a narrowed link's token passes the runtime's authorizer for the granted command only, an empty narrowing refuses every command, and its revocation is sent under the page's own token.
- `tests/page-actions.test.ts`: "copy" copies the text or URI the command answers; a refused copy becomes a notification; where `ClipboardItem` exists the write starts in the click (Safari); no clipboard is said plainly.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Page**, layer 5 of 8: the page's runtime and the React renderer that draws the view objects.

- Builds on: [`core.access`](../core.access), [`core.app-runtime`](../core.app-runtime), [`core.host.browser`](../core.host.browser), [`core.kernel`](../core.kernel).
- Used by: [`core.workbench.view-shadcn`](../../packages-react/core.workbench.view-shadcn), [`system.explorer`](../../fragments/system.explorer), [`apps/assistant`](../../apps/assistant), [`apps/chat`](../../apps/chat), [`apps/files`](../../apps/files), [`apps/notes`](../../apps/notes).
<!-- layer:end -->
