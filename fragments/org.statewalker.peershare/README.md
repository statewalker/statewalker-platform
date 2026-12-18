# @statewalker/fragment.peershare

The fragment `org.statewalker.peershare`: a member shares local HTTP services with Guests they invite. The Services travel over an HTTPeers mesh whose hub is the member's own page. It is sandclaw's PeerShare (`apps/peershare.app`, `peershare.share`, `peershare.share-react`) on the platform (statewalker-platform#326).

## Provides

- Commands, `org.statewalker.peershare/<local>`:
  - `sharer`: the caller's Sharer, its name and its Services;
  - `set-name` (`{ name }`): the name Guests see;
  - `add-service` (`{ name, kind, target, isDefault? }`): answers `{ id }`, the name made an id;
  - `edit-service` (`{ id, name, kind, target, isDefault? }`);
  - `remove-service` (`{ id }`);
  - `toggle-service` (`{ id, enabled }`): shown to Guests, or hidden;
  - `set-default` (`{ id }`);
  - `show`: the Sharer view;
  - `guest`: the Guest view.

  None is exposed to agents: sharing a machine's services is its owner's act.
- A Service's kind decides what it may share (httpeers-share's `checkServiceTarget`):
  - `bridged`: this computer or its network, through the local proxy;
  - `direct`: an https site with a domain name that allows the page with CORS.

  A refusal says why in the interface language (`refusal.<reason>`). There is exactly one Default while there is any Service: the first one, then whichever is made Default; a removed or switched-off Default passes to the first one left.
- Each member has their own Sharer. A command works on its caller's Sharer, so another member of the runtime neither reads nor changes it. The view objects are per member: `peershare-sharer-<user>` (type `org.statewalker.peershare/sharer`) and `peershare-guest-<user>` (type `org.statewalker.peershare/guest`), with `params.user`.
- Each view's data model gives the page what it needs to run the mesh: `services`, `mesh.relayAddrs` and `mesh.invitePage`. It also carries every text of the client half (`labels`, `src/texts.ts`) in the interface language.
- Settings (group PeerShare):
  - `relay`: the relay's multiaddrs, comma separated;
  - `invite-page`: the page invite links open; empty means this page as anyone opens it, without the `runtime` it names, so a Guest opens the application in a runtime of their own.
- Menus: View › PeerShare, View › PeerShare Invite.
- A server half (`server.ts`): each member's Sharer, which survives the runtime's sleep.
- The mesh in the page (`client/mesh/`), for the client half. It runs in the member's page, not in the runtime: the Services are on the member's machine, which only the member's browser reaches, and sharing stops when the page does.
  - `SharedServices`: the runtime's Services served to Guests at `/s` (httpeers-share's service table), each tested through the upstream Guests use (`probe`). Health is `ok`, `slow` or `down`, with a cause: `service-down`, `bridge-down` or `cors-missing`.
  - `upstreamKinds`: `bridged` through the local proxy (its address and key read per request), `direct` with `fetch`. Each also opens a Service's WebSocket for Guests' live connections.
  - `SharerHub`: the Sharer is the hub of its own mesh (httpeers-hub). Invites last 24 hours and are used once. The Guests list shows `online`, `away`, `left` or `revoked`. Revoke refuses the Guest's next request and ends the responses still streaming to it. A Guest's `POST /session/leave` ends its own membership.
  - `GuestSession`: Join redeems an Invite once; Resume comes back with the saved identity; Close session tells the Sharer and forgets the identity. The Guest learns within a heartbeat that it was revoked, and from its watch (every 5 s) that the Sharer went offline, came back, or changed its Services. `fetchService` and `openSocket` reach a Service over the mesh.
  - `browserMesh`: the Sharer's node and a Guest's member as httpeers-member's browser profile. Keys, the hub's members and the Guest's identity are kept in this browser's IndexedDB, one database per member, never in the runtime.
- The client half (`client/client.tsx`), drawn with `ui.view.shadcn` inside `webrun-views-react`'s tree:
  - `PeerShareSharer`: the name Guests see, Start and Stop sharing, the Services with their health and Test again, Share a service and Edit in a dialog, Remove confirmed in an alert dialog, the Guests with Invite (a link to copy) and Revoke, and the local proxy (address, key, its state, the command that starts it). Sharing starts when the view first opens and stops with the tab (`client/page.ts`, `SharerPage`). The local proxy's address and key are kept in this browser (`localStorage`); a pairing link (`#localUrl=…&t=…`) naming this machine fills them in (`client/proxy.ts`).
  - `PeerShareGuest`: an Invite joined, then a tab per shared Service, each in an iframe on a session origin of its own (`GuestPage`). Close session is confirmed in an alert dialog.
  - `start`: a page opened on an Invite (`#join=…`) takes it from the address bar and opens the Guest view, which joins it. The Invite never reaches the runtime.
- The session shell (`shell/`, see `shell/PROVENANCE.md`; built by `scripts/build-shell.mjs` into the assets `shell/…`). A session origin serves it at its root: `relay.html`, `relay-sw.js`, `_shell/relay.js`, `_shell/ws-shim.js` and `index.html`. The Guest's page frames `relay.html` and hands it a MessagePort; the session's ServiceWorker answers every other path over that port, and the page answers it over the mesh (`client/session.ts`).
  - The session origin cannot touch the page's storage, cookies or ServiceWorker, and the page reaches the origin only through the port.
  - Only the relay page may register, and only a parent page the shell accepts may hand it a port.
  - The WebSocket shim, put first in every HTML page a Service returns, hands the page's WebSockets to the Guest's page, which carries them over the mesh.

- `./session` (`client/session.ts`, TypeScript for a client half's build): the session origins as other fragments reuse them (the previewer's, statewalker/statewalker-root#859): `sessionOrigins(page, template)`, `sessionTemplate()`, `openSession` and `APP_SERVICE_KEY` (a session origin answering every request with a handler of the page), `openServiceSession` (with the WebSocket shim).

### Where sessions live

The session-origin isolation fits in the app runtime's page. The isolation is a property of each session origin, not of the page that drives it: the workbench page plays the role sandclaw's Guest page played, as the sandbox fragment's iframe on `sbx-<id>.localhost` does.

The shell is the one part outside the page, by construction. It must be served at the root of each session origin, and a fragment's assets are served under `/fragments/<id>/assets/`, where a ServiceWorker cannot control `/`.
- On the loopback, a session is `ps-<name>.localhost` on the page's port. Browsers resolve every `*.localhost` to the loopback, and the development server answers those names with the shell (`@statewalker/devkit.app-shell.node`'s `servePage`, its `hosts`). A shell on `*.localhost` accepts a page on the loopback as its parent.
- Elsewhere, a deployment publishes the built shell on a wildcard zone of its own, built for its zones (`PEERSHARE_SESSION_ZONE=s.example.org PEERSHARE_PARENT_ZONE=example.org`), and names it in the page: `<meta name="peershare-session-origin" content="https://{name}.s.example.org">`. This is how httpeers serves `*.s.httpeers.net`. Without either, the Guest view says no Service can open here: the page's own origin is never a fallback.

## Requires

- `@statewalker/system.l10n` (`L10n`) and the runtime's `Views`: the tokens in its `requires`.
- `@statewalker/core.kernel`; `@statewalker/httpeers-share` (the target rules, the service table, the probe, invites, tunnels).
- For the client half: `@statewalker/core.workbench.view-shadcn` (`useModel`, `runOn`), `@statewalker/ui.view.shadcn`, `@statewalker/webrun-views-react`, React; `@statewalker/webrun-http-browser` (the session shell and its client).
- For the mesh in the page: `@statewalker/httpeers-access`, `-core`, `-hub`, `-libp2p`, `-member`, `@statewalker/webrun-http-proxy`, `@libp2p/crypto`, `idb-keyval`; a relay (the `relay` setting).

## Use

The PeerShare application (`apps/peershare/application.ts`) includes it. Its texts in other languages are in the sidecar `org.statewalker.peershare.l10n` (de, fr, ru).

## Test

`tests/contract.test.ts`: the fragment and its api, with no agent exposure. `tests/services.test.ts`: what each kind may share, ids, and the one Default. `tests/mesh.test.ts` covers Dirk and Claudia on a real mesh on Node (`tests/support/mesh.ts`: a relay, nodes over TCP, WebSockets, circuits and WebRTC), with a real local proxy and an app with a WebSocket:
- the probe;
- join, its steps, the catalog and a request;
- a spent invite;
- revoke and its notice;
- resume after a closed tab;
- Close session;
- live connections, ended by revoke;
- the Sharer going offline and coming back with something new.

`tests/session.test.ts`: where sessions live, the shell's rules, the WebSocket shim. `tests/proxy.test.ts`: the local proxy's settings and check. `tests/page.test.ts`: the Sharer page and the Guest page on a real mesh, a Service's session answered through the local proxy. `tests/client.test.tsx` (jsdom): the components, their actions, and a page opened on an Invite.

`tests/app.test.ts` runs the commands and the views on its own test application (the fragment, system.l10n and system.workbench; `@statewalker/core.host.node/testing`), signed in through the edge: each member's Sharer kept across a sleep, refusals, no agent tool, the Sharer and Guest views. Its language, with its sidecar, and the whole mesh in Chromium run in `apps/peershare`. Run them with `pnpm test`.
