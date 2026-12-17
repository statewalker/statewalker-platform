// The PeerShare fragment (statewalker/statewalker-platform#326): sandclaw's PeerShare on the
// platform. A member shares local HTTP services with Guests they invite, over an HTTPeers mesh whose
// hub is the member's own page. The runtime keeps each member's Sharer (its name and Services); the
// Sharer view and the Guest view are drawn by the client half, which runs the mesh in the page and
// opens each shared Service in an isolated session origin of its own.

import { defineFragment, setting, settingsGroup, Views } from "@statewalker/core.kernel";
import { L10n } from "@statewalker/system.l10n/api";
import { ID, type Settings } from "./api.js";
import { commands, menus } from "./commands.js";
import { server } from "./server.js";
import { views } from "./views.js";

const defaults: Settings = { relay: "", "invite-page": "" };
const own = setting<Settings>;

const settings = () => [
  settingsGroup({ id: "peershare", title: "PeerShare", order: 40 }),
  own({
    key: "relay",
    group: "peershare",
    title: "Relay",
    description: "The relay every peer reaches the mesh through: its multiaddrs, comma separated",
    type: "string",
  }),
  own({
    key: "invite-page",
    group: "peershare",
    title: "Invite page",
    description: "The page invite links open (empty: this page)",
    type: "string",
  }),
];

export default defineFragment({
  id: ID,
  version: "1.0.0",
  title: "PeerShare",
  settings: defaults,
  requires: [L10n, Views],
  server,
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
  contributes: (f) => [...views(f), ...commands(f), ...menus(), ...settings()],
});
