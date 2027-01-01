// What the help says of PeerShare. English here; the other languages are the sidecar's, under
// `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { GUEST_TYPE, SHARER_TYPE, ShowGuest, ShowSharer } from "./api.js";

export const peershareHelp: HelpContribution = {
  groups: [{ id: "machines", title: "Work with other machines", order: 40 }],
  topics: [
    {
      id: "peershare",
      group: "machines",
      order: 20,
      title: "Show someone a service of your computer",
      text: `**PeerShare** lets someone open, in their browser, a web page or a service that runs on your computer: a site you are building, for example. Nothing is copied: it works while your page is open.

1. View › PeerShare: set a relay (below), add the service with its address, such as \`http://localhost:5173\`, and press **Start sharing**.
2. **Invite** gives a link for one person. Send it.
3. They open the link, or paste it in View › **PeerShare Invite**, and press **Join**.

**What is a relay?** A small server on the internet through which two browsers find each other. It can't read what they send. You need the address of one: whoever runs your team's servers can give it to you. It looks like this:

\`/dns4/relay.example.com/tcp/443/wss/p2p/12D3KooW…\`

Put it in Settings › PeerShare › **Relay**. Several addresses are separated by commas.

To work on the same files with someone, invite them to this workspace instead.`,
      keywords: ["relay", "invite", "guest", "localhost", "port", "tunnel", "share", "multiaddr"],
      views: [SHARER_TYPE, GUEST_TYPE],
      commands: [ShowSharer.id, ShowGuest.id],
      related: ["org.statewalker.file-sync/file-sync"],
    },
  ],
};
