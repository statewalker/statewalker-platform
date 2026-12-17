// The sandbox fragment (statewalker/statewalker-root#848): untrusted code (a user's or an agent's
// script) runs in an iframe on a random origin with a CellB runtime of its own, and reaches the
// system only through a broker in the page, over a MessagePort, within a grant (one folder,
// selected commands, proxied network) that is empty by default and shown on the page. Its instance
// holds the grant; its client half holds the iframe and the broker, whose commands go to the app
// runtime under the page's token narrowed to the grant. statewalker-platform's old apps/sandbox
// demo rebuilt on the platform (ADR 2026-11-19-code-kinds-and-trust).

import { defineFragment, Views } from "@statewalker/core.kernel";
import { ID } from "./api.js";
import { commands, menus } from "./commands.js";
import { server } from "./server.js";
import { views } from "./views.js";

export default defineFragment({
  id: ID,
  version: "1.0.0",
  title: "Sandbox",
  requires: [Views],
  server,
  // its client half: the grant panel, the script panel, the iframe and the broker; `runtime` is
  // the iframe's page script (client/runtime.ts), served beside it
  client: {
    source: "../client/client.tsx",
    components: ["SandboxGrant", "SandboxScript"],
    entries: { runtime: "../client/runtime.ts" },
  },
  // the iframe's page (its CSP, its script)
  assets: ["frame.html"],
  contributes: (f) => [...views(f), ...commands(f), ...menus()],
});
