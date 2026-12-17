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

## Requires

- `@statewalker/system.l10n` (`L10n`) and the runtime's `Views`: the tokens in its `requires`.
- `@statewalker/core.kernel`; `@statewalker/httpeers-share` (the target rules).

## Use

The PeerShare application (`apps/platform-model/apps/peershare.ts`) includes it.

## Test

`tests/contract.test.ts`: the fragment and its api, with no agent exposure. `tests/services.test.ts`: what each kind may share, ids, and the one Default. The commands and the views run on a runtime in `apps/platform-model/test/peershare.test.ts`. Run them with `pnpm test`.
