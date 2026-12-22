# @statewalker/core.shell.browser

The platform's shell in a browser page: the workbench around an application (menu bar, status and activity bars, dialogs, notifications, settings, the vault's password or passkey), DockView on a desktop or a stack of tabs on a phone, and every surface the app runtime's view hub sends, drawn with shadcn/ui. An application's page entry calls `startPage` and gets all of it. Below it are two parts without React, each an entry of its own: how a page reaches its app runtime (`./connection`) and the vault's client half (`./vault`).

## Provides

- `startPage(options)`: connects to the app runtime (creating it when it does not exist), serves this browser's storages to it, and draws every surface its view hub sends. It opens the application's initial `layout` (each view's command, in its dock area) before drawing the dock. Options (`PageOptions`): `base`, `runtime`, `application`, `onCreate` (a new runtime's first data), `homeProject`, `afterStart`; both hooks get a `PageStart` (`rt`, `run`, `hasOpfs`, `application`).
- The application's brand (`Branding`, from the runtime's `describe`; statewalker/statewalker-root#915): its title in the header and the tab, its logo (one per theme, else its accent) in the header, its favicon, its tokens as CSS variables (light on `:root:not(.dark)`, dark on `.dark`, each winning over the page's own in its theme), and its fonts (`--font-sans`, `--font-mono`, and the stylesheets that load them). Its files are relative to the page's build, where `appBuilder` copies the application's `web/assets/`. An application built for one brand may still restyle the page at build time in its own `web/styles.css`. The header says where the runtime runs without naming the platform ("in this tab", "server"), and shows the runtime's id unless the brand sets `runtimeBadge: false` (statewalker/statewalker-root#917). Not brandable, because renaming them breaks data or peers: the protocol and storage identifiers `x-statewalker-peer` (the peer header), `statewalker.layout:` (saved layouts' keys), the vault's key-derivation info, and the files' drag MIME type `application/x-statewalker-files`.
- The page's language and direction: `lang` and `dir` on the document follow the user's display language without a reload, `dir="rtl"` for a right-to-left one (from `Intl.Locale`'s text info, else the list ar, he, fa, ur). Radix's primitives (menus and submenus, tabs, toolbars) get the same direction through the kit's `DirectionProvider`, since they do not read the document's.
- A layout per device mode (desktop, tablet, phone): DockView's arrangement, or the phone's tab in front, kept in this browser per runtime, mode and direction (a right-to-left one under `statewalker.layout:<runtime>:<mode>:rtl`), and restored with only the surfaces still open.
- Right-to-left: the zones are logical, so under `dir="rtl"` a `side` view opens right of the editors and an `aside` view left of them, and a group of the main area (`SurfaceGroup.direction`, `"end"` or `"below"`; the old `"right"` is read as `"end"` for one release) splits off at the editors' end. DockView itself stays left-to-right (its drop targets, tab reordering and tab overflow break under `dir="rtl"`, statewalker/statewalker-root#912); a panel's contents follow the document's direction, and each tab's title its own (`dir="auto"`).
- Logical CSS throughout (statewalker/statewalker-root#914): the chrome, the settings dialog and `./styles.css` (Markdown and rich-text lists, quotes, tables and callouts) use logical utilities and properties, so they follow the page's direction.
- `pageRegistry`: the page's components (the basic types, the workbench's own surfaces and settings dialog, A2UI) and those the fragments' client halves add.
- `configurePage`, from `./connection`.
- What client halves draw with: `useT`, `useModel`, `runOn`, `useContextMenu`, `MenuItem`, `useDrop`, `DRAG_TYPE`, `dragProps`, `useNarrow`, `useCoarse`, `CopyValue` (a value with its Copy button, what `CopyText` draws).
- `./styles.css`: the page's styles every application imports after Tailwind: shadcn/ui's tokens (light and dark), DockView themed with the same tokens, the editors' syntax colours, and the sources this page and its renderer use. The application names its own fragments' sources.

### `./connection`: a page and its app runtime

What a page needs to work with its app runtime, without React: it reaches the runtime on either host (a server, or CellB in the tab), runs commands, serves the storages only the page holds, and handles menu items that upload, download or copy. Fragments' client halves may use it.

- The page and its runtime: the host (`HOST`, `?host=server` or `browser`), `RUNTIME`, `APPLICATION`, `BASE` and `configurePage`; `call`, `rt` and `run(token, args)` over the runtime's JSON API; `content` (a resource's bytes); `connect` (the view hub's and the storages' sockets). On the browser host the page starts `cellb-host.js` beside the build, passing on `?debug=1`, and `?mesh=<file>.json` (the tab's mesh configuration, system.peers' `./browser`) only as a plain file name.
- `narrow(code, params)` (and `narrower`): a link to the page's runtime under the page's session token narrowed by one more Biscuit block (core.sdk/access/tokens `attenuate`), whose `revoke()` revokes it on the runtime. The page gives it to client halves as `ClientContext.narrow`; a sandbox's broker runs its grant with it.
- Storages: `servePageStorages(runtime)` (OPFS directories and picked folders, served over `core.host/page`), `pageStorages` (what this browser can keep), `grantFolder(handle)`.
- `runPageItem(item, uri?)`: the page's part of a menu item that needs a page. "upload" picks files in the click and passes them to the item's command as base64; "download" saves the `{ name, base64 }` the command answers; "copy" writes the text it answers (`text`, else `uri`) to the clipboard. An error becomes a notification.

### `./vault`: the vault's client half

`createVault`, `unlockVault`, `seal`, `unseal`, `vaultAgent`, and `pageVault` with `vaultPrompts` (the password a dialog asks for, or the passkey this browser remembers). A passkey on this device unlocks the vault too: `addPasskey`, `unlockWithPasskey`, `passkeyStore` and `webauthnPrf` (WebAuthn's PRF extension) keep the data key wrapped by the passkey in this browser, never in the profile. The key never leaves the page. It needs only WebCrypto, so it also runs on Node or in a CLI.

## Requires

- `@statewalker/core.host/page` (the storage connection's page end, the API paths), `@statewalker/core.sdk` (`./a2ui`, the messages; `./client`, the client half's contract; `./access/tokens`, `attenuate`), `@statewalker/core.host.browser` (picked folders), `@statewalker/webrun-files` and `webrun-files-browser`.
- `@statewalker/system.workbench`: the surfaces it draws (the workbench, its settings dialog, and the member's own dialogs, `workbench-dialogs-…`).
- `@statewalker/core.ui.view-shadcn`, `@statewalker/webrun-views`, `@statewalker/webrun-views-react`, `dockview-react`; React and React DOM as peers.
- A browser: `location`, `fetch`, `WebSocket`, WebCrypto, OPFS and the File System Access API where available.

## Use

An application's page is its `web/index.html`, its `web/styles.css` (Tailwind, this package's `./styles.css`, and `@source` lines for its fragments) and a `web/main.tsx`:

```ts
import { startPage } from "@statewalker/core.shell.browser";

startPage({
  base: new URL(".", import.meta.url), // the build is beside this module
  runtime: "alice/files",
  application: "files",
  homeProject: "notes",
});
```

The address can name another runtime or application (`?runtime=`, `?app=`).

The vault alone, with `./vault`:

```ts
import { createVault, seal, unlockVault, unseal } from "@statewalker/core.shell.browser/vault";

const { header, key } = await createVault("open sesame");
const sealed = await seal(key, { secret: "s3-key" });
await unseal(await unlockVault(header, "open sesame"), sealed); // { secret: "s3-key" }
```

A fragment's client half runs commands with `run(token, args)` from `./connection`, as `system.explorer`'s does.

## Test

jsdom with React Testing Library (`tests/shell/styles.test.ts` on Node), `pnpm test`:

- `tests/shell/registry.test.tsx`: `pageRegistry` draws the basic types and the platform's, registers a client half's React component and what it says of its surfaces, adds a component a client half defines, and draws A2UI's Button and TextField with webrun-views-react's own.
- `tests/shell/connection-views.test.ts`: a page's own connection view (`<view>@<client>`, statewalker/statewalker-root#909) is not a panel; an editor whose file name holds an `@`, or another page's view, is.
- `tests/shell/placement.test.ts`: where a new panel opens: by its zone or its group, the zones and a group's `"end"` mirrored under right-to-left, the old `"right"` read as `"end"`.
- `tests/shell/layout.test.ts`: the initial layout runs the views' commands in order and places each surface in its area (the layout's, else its client half's, else `main`), skipping a view whose fragment is missing or fails.
- `tests/shell/layouts.test.ts`: the device mode; each mode's layout kept apart per runtime, and a right-to-left one apart from the left-to-right one; restored with only the surfaces still open; the phone's tab in front.
- `tests/shell/menubar.test.tsx`, `tests/shell/bars.test.tsx`, `tests/shell/toasts.test.tsx`: the menu bar as a shadcn Menubar; the status and activity bars' items; a notification's actions as buttons that run their command.
- `tests/shell/direction.test.tsx`: a locale's direction, from `Intl.Locale` or the fallback list; `lang` and `dir` on the document switching with the language, and back.
- `tests/shell/text.test.tsx`: a long unbroken Text wraps inside its panel; CopyText copies its value.
- `tests/shell/vault.test.tsx`: the vault dialog unlocks with a remembered passkey, gives the password and asks to remember it with a passkey, and offers no passkey where the browser cannot make one.
- `tests/shell/styles.test.ts`: every folder the styles scan exists, every stylesheet they import resolves, and the shadcn tokens are there.
- `tests/connection/worker-url.test.ts`: the worker is `cellb-host.js` beside the build, `debug` passes on, and a mesh configuration only as a `.json` file beside the build.
- `tests/vault/vault.test.ts`: a sealed value unseals with the vault's password and not another; the agent creates the vault on the first seal and asks once.
- `tests/vault/passkey.test.ts`: a passkey (a fake PRF) unlocks the vault and another device's does not; the agent offers the passkey this browser remembers, and remembers one when asked.
- `tests/connection/narrow.test.ts`: a narrowed link's token passes the runtime's authorizer for the granted command only, an empty narrowing refuses every command, and its revocation is sent under the page's own token.
- `tests/connection/page-actions.test.ts`: "copy" copies the text or URI the command answers; a refused copy becomes a notification; where `ClipboardItem` exists the write starts in the click (Safari); no clipboard is said plainly.
- `tests/layering.test.ts`: `src/vault` imports nothing of the package, `src/connection` only the vault, and neither imports React; the shell reaches both through their entries.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Page**, layer 4 of 7: the page's connection to its runtime and the React renderer that draws the view objects.

- Builds on: [`core.host`](../core.host), [`core.host.browser`](../core.host.browser), [`core.sdk`](../core.sdk), [`core.ui.view-shadcn`](../core.ui.view-shadcn), [`system.workbench`](../../fragments/system.workbench).
- Used by: [`org.statewalker.build`](../../fragments/org.statewalker.build), [`org.statewalker.chat`](../../fragments/org.statewalker.chat), [`org.statewalker.doc-versions`](../../fragments/org.statewalker.doc-versions), [`org.statewalker.fsm-process`](../../fragments/org.statewalker.fsm-process), [`org.statewalker.git`](../../fragments/org.statewalker.git), [`org.statewalker.image`](../../fragments/org.statewalker.image), [`org.statewalker.matrix`](../../fragments/org.statewalker.matrix), [`org.statewalker.notes`](../../fragments/org.statewalker.notes), [`org.statewalker.peershare`](../../fragments/org.statewalker.peershare), [`org.statewalker.preview`](../../fragments/org.statewalker.preview), [`org.statewalker.sandbox`](../../fragments/org.statewalker.sandbox), [`org.statewalker.search`](../../fragments/org.statewalker.search), [`org.statewalker.wiki`](../../fragments/org.statewalker.wiki), [`system.explorer`](../../fragments/system.explorer), [`system.jobs`](../../fragments/system.jobs), [`apps/assistant`](../../apps/assistant), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/file-sync`](../../apps/file-sync), [`apps/files`](../../apps/files), [`apps/notes`](../../apps/notes), [`apps/peershare`](../../apps/peershare), [`apps/processes`](../../apps/processes), [`apps/sandbox`](../../apps/sandbox), [`apps/template`](../../apps/template).
<!-- layer:end -->
