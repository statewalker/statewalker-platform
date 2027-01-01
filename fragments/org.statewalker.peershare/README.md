# @statewalker/fragment.peershare

Lets a member share HTTP services on their own machine (a dev server, a local app, a site that allows it) with Guests they invite by link. Guests reach the services over an HTTPeers mesh whose hub is the member's own page, each service opened in an isolated session origin; sharing stops when the member's page closes.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.peershare/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `sharer` | PeerShare | read |  |  |
| `set-name` | Set the Sharer's Name | write |  |  |
| `add-service` | Add a Shared Service | write |  | `refused` |
| `edit-service` | Edit a Shared Service | write |  | `refused` |
| `remove-service` | Remove a Shared Service | write |  | `refused` |
| `restore-service` | Bring a Shared Service Back | write |  | `refused` |
| `toggle-service` | Pause or Resume a Shared Service | write |  | `refused` |
| `set-default` | Make a Service the Default | write |  | `refused` |
| `show` | PeerShare | read |  |  |
| `guest` | PeerShare Invite | read |  |  |

**View types**

`org.statewalker.peershare/sharer`, `org.statewalker.peershare/guest`

**Menu items and keys**

- View: PeerShare (`show`); PeerShare Invite (`guest`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.peershare/sharers` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `org.statewalker.peershare/relay` | `""` | Relay (string, group `peershare`) |
| `org.statewalker.peershare/invite-page` | `""` | Invite page (string, group `peershare`) |

**Halves**

- Server part (its fragment instance): `sharer`, `setName`, `add`, `edit`, `remove`, `restore`, `toggle`, `setDefault`.
- Client half (`../client/client.tsx`): the components `PeerShareSharer`, `PeerShareGuest`.
- Assets: `shell/relay.html`, `shell/relay-sw.js`, `shell/index.html`, `shell/_shell/relay.js`, `shell/_shell/ws-shim.js`.

**Requires**

`system.l10n/api` (adapter), `runtime/views` (adapter)
<!-- provides:end -->

- The commands keep the caller's Sharer: `sharer` answers its name and Services; `set-name` sets the name Guests see; `add-service` (`{ name, kind, target, isDefault? }`) answers `{ id }`, the name made an id (a name another Service has is refused, `name-taken`); `edit-service`, `remove-service`, `toggle-service` (`{ id, enabled }`: off pauses it) and `set-default` change them; `show` opens the Sharer view and `guest` the Guest view. None is exposed to agents: sharing a machine's services is its owner's act.
- A Service's kind decides what it may share (httpeers-share's `checkServiceTarget`):
  - `bridged`: this computer or its network, through the local proxy;
  - `direct`: an https site with a domain name that allows the page with CORS.

  A refusal says why in the interface language (`refusal.<reason>`). There is exactly one Default while there is any Service: the first one, then whichever is made Default; a removed or switched-off Default passes to the first one left.
- Each member has their own Sharer. A command works on its caller's Sharer, so another member of the runtime neither reads nor changes it. The view objects are per member: `peershare-sharer-<user>` (type `org.statewalker.peershare/sharer`) and `peershare-guest-<user>` (type `org.statewalker.peershare/guest`), with `params.user`.
- Each view's data model gives the page what it needs to run the mesh: `services`, `mesh.relayAddrs` and `mesh.invitePage`. It also carries every text of the client half (`labels`, `src/texts.ts`) in the interface language. Each view's tab title and icon are its view type's, and the Sharer view reloads whenever a Sharer changes (the server part announces `SharerChanged`); the server part is reached only through the `Sharers` adapter, a plain forward of its seven methods (`forward(...)`), which acts as each call's caller. A refused draft crosses from the server part as data (`failed("refused", { reason })`), and the command tells it in the interface language.
- Settings (group PeerShare):
  - `relay`: the relay's multiaddrs, comma separated;
  - `invite-page`: the page invite links open; empty means this page as anyone opens it, without the `runtime` it names, so a Guest opens the application in a runtime of their own.
- A server part (`src/server.ts`, the package's `./server` entry, which the runtime half never imports): each member's Sharer, which survives the runtime's sleep; its methods are checked against `SharersApi` (`ServerOf<SharersApi>`).
- `src/api.ts` builds every key from `ID` written once (`declare(ID)`, `@statewalker/core.sdk/schema`), its schemas core.sdk's builders; `src/index.ts` declares its contributions as data, an array read without running anything; its version is its `package.json`'s.
- The mesh in the page (`client/mesh/`), for the client half. It runs in the member's page, not in the runtime: the Services are on the member's machine, which only the member's browser reaches, and sharing stops when the page does.
  - `SharedServices`: the runtime's Services served to Guests at `/s` (httpeers-share's service table), each tested through the upstream Guests use (`probe`). Health is `ok`, `slow` or `down`, with a cause: `service-down`, `bridge-down` or `cors-missing`.
  - `upstreamKinds`: `bridged` through the local proxy (its address and key read per request), `direct` with `fetch`. Each also opens a Service's WebSocket for Guests' live connections.
  - `SharerHub`: the Sharer is the hub of its own mesh (httpeers-hub). Invites last 24 hours and are used once. The Guests list shows `online`, `away`, `left` or `revoked`. Revoke refuses the Guest's next request and ends the responses still streaming to it. A Guest's `POST /session/leave` ends its own membership.
  - `GuestSession`: Join redeems an Invite once; Resume comes back with the saved identity; Close session tells the Sharer and forgets the identity. The Guest learns within a heartbeat that it was revoked, and from its watch (every 5 s) that the Sharer went offline, came back, or changed its Services. `fetchService` and `openSocket` reach a Service over the mesh.
  - `browserMesh`: the Sharer's node and a Guest's member as httpeers-member's browser profile. Keys, the hub's members and the Guest's identity are kept in this browser's IndexedDB, one database per member, never in the runtime.
- The client half (`client/client.tsx`), drawn with `core.ui.view-shadcn` inside `webrun-views-react`'s tree:
  - `PeerShareSharer`: the name Guests see, Start and Stop sharing, the Services with their health, Pause or Resume and Test again, Share a service and Edit in a dialog (`client/service-form.tsx`: `ServiceForm`; where a Service is follows from its address, and a mistake is said by its field), Remove (confirmed, as every loss is: `client/confirm.tsx`), the Guests by name, with when they joined, Revoke (confirmed) and Invite, a dialog that asks whom it is for, then shows the link to copy (the page's own `CopyValue`), its QR code and how long it is good for, and says when it is used or expired (`client/sharer-guests.tsx`: `InviteDialog`, `GuestList`), and the local proxy (address, key, its state, the command that starts it). Inviting needs a saved name and a shared Service. When the browser would ask about local network access, the view says why first, and reaches nothing on this machine until the Sharer connects. Sharing starts when the view first opens and stops with the tab (`client/page.ts`, `SharerPage`). The local proxy's address and key are kept in this browser (`localStorage`); a pairing link (`#localUrl=…&t=…`) naming this machine fills them in (`client/proxy.ts`).
  - `PeerShareGuest`: an Invite a page was opened on, shown with Join and Decline (`client/guest-screens.tsx`: `GuestInvite`); it joins only when the Guest says so, except a Guest who joined that Sharer before, who is let back in. A Sharer who does not answer is said so, with Try again (`unreachable`, not the `machine-offline` of a Guest who was in). A used or expired Invite, a declined one and a revoked session each end on a page saying what to do (`GuestEnd`). Once in (`client/guest-viewer.tsx`: `GuestViewer`), a tab per Service, each in an iframe on a session origin of its own (`GuestPage`). A paused Service keeps its tab and says who paused it; one that does not answer, though its Sharer does, says so with Try again; a Sharer who went offline is said so in a toast that stays until they are back, over the dimmed page, which reconnects by itself. Close session is confirmed.
  - `start`: a page opened on an Invite (`#join=…`) takes it from the address bar and opens the Guest view, which shows it. The Invite never reaches the runtime.
- The session shell (`client/shell/`, from sandclaw's PeerShare, see `client/shell/PROVENANCE.md`; built by `scripts/build-shell.mjs` into the assets `shell/…`). A session origin serves it at its root: `relay.html`, `relay-sw.js`, `_shell/relay.js`, `_shell/ws-shim.js` and `index.html`. The Guest's page frames `relay.html` and hands it a MessagePort; the session's ServiceWorker answers every other path over that port, and the page answers it over the mesh (`client/session.ts`).
  - The session origin cannot touch the page's storage, cookies or ServiceWorker, and the page reaches the origin only through the port.
  - Only the relay page may register, and only a parent page the shell accepts may hand it a port.
  - The WebSocket shim, put first in every HTML page a Service returns, hands the page's WebSockets to the Guest's page, which carries them over the mesh.

- `./session` (`src/session.ts`, browser code for a client half): the session origins as other fragments reuse them (the previewer's): `sessionOrigins(page, template)`, `sessionTemplate()`, `openSession` and `APP_SERVICE_KEY` (a session origin answering every request with a handler of the page), `openServiceSession` (with the WebSocket shim).

### Where sessions live

The session-origin isolation fits in the app runtime's page. The isolation is a property of each session origin, not of the page that drives it: the workbench page plays the role sandclaw's Guest page played, as the sandbox fragment's iframe on `sbx-<id>.localhost` does.

The shell is the one part outside the page, by construction. It must be served at the root of each session origin, and a fragment's assets are served under `/fragments/<id>/assets/`, where a ServiceWorker cannot control `/`.
- On the loopback, a session is `ps-<name>.localhost` on the page's port. Browsers resolve every `*.localhost` to the loopback, and the development server answers those names with the shell (`@statewalker/devkit.app.node`'s `servePage`, its `hosts`). A shell on `*.localhost` accepts a page on the loopback as its parent.
- Elsewhere, a deployment publishes the built shell on a wildcard zone of its own, built for its zones (`PEERSHARE_SESSION_ZONE=s.example.org PEERSHARE_PARENT_ZONE=example.org`), and names it in the page: `<meta name="peershare-session-origin" content="https://{name}.s.example.org">`. This is how httpeers serves `*.s.httpeers.net`. Without either, the Guest view says no Service can open here: the page's own origin is never a fallback.
- Without a mesh, the view says what it needs and who can give it, and leads to its help page.

## Requires

- `@statewalker/system.l10n` (`L10n`) and the runtime's `Views`: the tokens in its `requires`.
- `@statewalker/core.sdk`; `@statewalker/httpeers-share` (the target rules, the service table, the probe, invites, tunnels).
- For the client half: `@statewalker/core.shell.browser` (`useModel`, `runOn`), `@statewalker/core.ui.view-shadcn`, `@statewalker/webrun-views-react`, React; `@statewalker/webrun-http-browser` (the session shell and its client).
- For the mesh in the page: `@statewalker/httpeers-access`, `-core`, `-hub`, `-libp2p`, `-member`, `@statewalker/webrun-http-proxy`, `@libp2p/crypto`, `idb-keyval`; a relay (the `relay` setting).

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import runtimeHalf from "@statewalker/fragment.peershare";
import { AddService, GetSharer, SetName } from "@statewalker/fragment.peershare/api";
import { server } from "@statewalker/fragment.peershare/server";

// its two halves are built and loaded apart: pair them (a host's loader does the same)
const peershare = withServer(runtimeHalf, server);
const app = await testApplication([l10n, workbench, peershare]);
await app.run(SetName, { name: "Dirk" });
await app.run(AddService, { name: "Dev server", kind: "bridged", target: "http://localhost:5173" }); // { id: "dev-server" }
await app.run(GetSharer); // { name: "Dirk", services: [{ id: "dev-server", enabled: true, isDefault: true, … }] }
```

A target its kind cannot share fails `refused`, with its reason and why in the interface language (`direct` with `http://example.org`: `{ reason: "needs-https", message: "A website must use https://" }`). Its tests pair the halves by its package's entries and take its version from `package.json`: `await fragmentPackage(new URL("..", import.meta.url))` (`@statewalker/core.host.node/testing`). An application includes it by listing `org.statewalker.peershare` in its `Application.fragments`, as the PeerShare application (`apps/peershare/application.ts`) does, and pairs its halves in its `catalog.ts` (`withServer(runtime, server, { version })`). Its texts in other languages are in the sidecar `org.statewalker.peershare.l10n` (de, fr, ru).

## Test

- `tests/contract.test.ts`: the fragment's id is its api's `ID`, its commands are under it and none is an agent's with their title, output and descriptions, its tokens are plain data, byte for byte the tokens of the API before `declare(ID)` (`tests/fixtures/api-before.json`), its menu items are as before, the runtime half alone has no server part and no version and its package pairs it with both, its settings are empty by default, and each member's views have ids of their own.
- `tests/services.test.ts`: which targets each kind may share, ids made from names, a name used once, and the one Default handed on.
- `tests/app.test.ts`, on its own test application (`system.l10n`, `system.workbench` and the fragment, Node): a Sharer's name and Services kept across a sleep; a target a kind cannot share refused with code `refused`, saying why; no agent tool; the Sharer view gives the page the Services, the relay and the Invite page, and its actions change them; the Guest view is the member's own; each member has their own Sharer.
- `tests/mesh.test.ts`: Dirk shares and Claudia joins on a real mesh on Node (`tests/support/mesh.ts`: a relay, nodes over TCP, WebSockets, circuits and WebRTC), with a real local proxy and an app with a WebSocket: the probe; join, the catalog and a request; a spent invite; revoke and its notice; resume after a closed tab; Close session; live connections ended by revoke; the Sharer going offline and coming back with something new.
- `tests/page.test.ts`: the Sharer page and the Guest page on a real mesh: nothing starts without a relay, a Service's session is answered over the mesh through the local proxy, one that hangs up is told from an absent Sharer, and an Invite is joined only when the Guest says so: declined, tried while the Sharer is away, then joined, and resumed. A Guest is named in the Guests list as its Invite was.
- `tests/session.test.ts`: where sessions live, session names, the shell's rules, and the WebSocket shim.
- `tests/proxy.test.ts`: the local proxy's settings, pairing links, its check, and which browsers reach a loopback proxy from a secure page.
- `tests/client.test.tsx` (jsdom): the client half and its shell assets, the components and their actions, a page opened on an Invite, and each state of the Guest's screens, the Guest's viewer, the Invite dialog and the Guests list.
- Its languages, with the sidecar, and the whole mesh in Chromium run in `apps/peershare`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.preview`](../org.statewalker.preview), [`org.statewalker.sites`](../org.statewalker.sites), [`apps/code-studio`](../../apps/code-studio), [`apps/file-sync`](../../apps/file-sync), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/peershare`](../../apps/peershare).
<!-- layer:end -->
