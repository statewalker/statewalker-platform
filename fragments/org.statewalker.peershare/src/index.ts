// The PeerShare fragment's runtime half (statewalker/statewalker-platform#326): sandclaw's
// PeerShare on the platform. A member shares local HTTP services with Guests they invite, over an
// HTTPeers mesh whose hub is the member's own page. The runtime keeps each member's Sharer (its name
// and Services); the Sharer view and the Guest view are drawn by the client half, which runs the
// mesh in the page and opens each shared Service in an isolated session origin of its own. In the
// fragment declaration API (statewalker/statewalker-root#1012): its `Sharers` adapter, a plain
// forward, is the only gateway to its server part, and each view's tab is its view type's. Its
// contributions are data (an array), read without running anything. It never imports the server
// part (src/server.ts, the `./server` entry): the host pairs the two halves.

import {
  adapter,
  defineFragment,
  forward,
  provide,
  setting,
  settingsGroup,
  Views,
} from "@statewalker/core.sdk";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import { ID, Sharers } from "./api.js";
import { commands } from "./commands.js";
import { peershareHelp } from "./help.js";
import { views } from "./views.js";

export default defineFragment({
  id: ID,
  title: "PeerShare",
  // the relay every peer reaches the mesh through (multiaddrs, one per line or comma separated),
  // and the page Invites open (empty: this page)
  settings: { relay: "", "invite-page": "" },
  requires: [L10n, Views],
  // its client half: the Sharer and the Guest, the mesh in the page (client/client.tsx)
  client: { source: "../client/client.tsx", components: ["PeerShareSharer", "PeerShareGuest"] },
  // the session shell (scripts/build-shell.mjs): what every session origin serves at its root
  assets: [
    "shell/relay.html",
    "shell/relay-sw.js",
    "shell/index.html",
    "shell/_shell/relay.js",
    "shell/_shell/ws-shim.js",
  ],
  contributes: [
    // each member's Sharer, as the caller
    adapter(
      Sharers,
      forward("sharer", "setName", "add", "edit", "remove", "restore", "toggle", "setDefault"),
    ),
    ...views,
    ...commands,
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => peershareHelp }) }),
    settingsGroup({ id: "peershare", title: "PeerShare", icon: "share-2", order: 40 }),
    setting({
      key: "relay",
      group: "peershare",
      title: "Relay",
      description:
        "The address of the relay through which browsers find each other, such as /dns4/relay.example.com/tcp/443/wss/p2p/12D3Koo…; several, separated by commas. Whoever runs your servers can give you one",
      type: "string",
    }),
    setting({
      key: "invite-page",
      group: "peershare",
      title: "Invite page",
      description: "The page invite links open (empty: this page)",
      type: "string",
    }),
  ],
});
