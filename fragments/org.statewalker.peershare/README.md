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
  - `invite-page`: the page invite links open; empty means this page.
- Menus: View › PeerShare, View › PeerShare Invite.
- A server half (`server.ts`): each member's Sharer, which survives the runtime's sleep.
- The mesh in the page (`client/mesh/`), for the client half. It runs in the member's page, not in the runtime: the Services are on the member's machine, which only the member's browser reaches, and sharing stops when the page does.
  - `SharedServices`: the runtime's Services served to Guests at `/s` (httpeers-share's service table), each tested through the upstream Guests use (`probe`). Health is `ok`, `slow` or `down`, with a cause: `service-down`, `bridge-down` or `cors-missing`.
  - `upstreamKinds`: `bridged` through the local proxy (its address and key read per request), `direct` with `fetch`. Each also opens a Service's WebSocket for Guests' live connections.
  - `SharerHub`: the Sharer is the hub of its own mesh (httpeers-hub). Invites last 24 hours and are used once. The Guests list shows `online`, `away`, `left` or `revoked`. Revoke refuses the Guest's next request and ends the responses still streaming to it. A Guest's `POST /session/leave` ends its own membership.
  - `GuestSession`: Join redeems an Invite once; Resume comes back with the saved identity; Close session tells the Sharer and forgets the identity. The Guest learns within a heartbeat that it was revoked, and from its watch (every 5 s) that the Sharer went offline, came back, or changed its Services. `fetchService` and `openSocket` reach a Service over the mesh.
  - `browserMesh`: the Sharer's node and a Guest's member as httpeers-member's browser profile. Keys, the hub's members and the Guest's identity are kept in this browser's IndexedDB, one database per member, never in the runtime.

## Requires

- `@statewalker/system.l10n` (`L10n`) and the runtime's `Views`: the tokens in its `requires`.
- `@statewalker/core.kernel`; `@statewalker/httpeers-share` (the target rules, the service table, the probe, invites, tunnels).
- For the mesh in the page: `@statewalker/httpeers-access`, `-core`, `-hub`, `-libp2p`, `-member`, `@statewalker/webrun-http-proxy`, `@libp2p/crypto`, `idb-keyval`; a relay (the `relay` setting).

## Use

The PeerShare application (`apps/platform-model/apps/peershare.ts`) includes it.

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

The commands and the views run on a runtime in `apps/platform-model/test/peershare.test.ts`. Run them with `pnpm test`.
