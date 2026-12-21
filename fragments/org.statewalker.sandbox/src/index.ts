// The sandbox fragment (statewalker/statewalker-root#848): untrusted code (a user's or an agent's
// script) runs in an iframe on a random origin with a CellB runtime of its own, and reaches the
// system only through a broker in the page, over a MessagePort, within a grant (one folder,
// selected commands, proxied network) that is empty by default and shown on the page. Its instance
// holds the grant; its client half holds the iframe and the broker, whose commands go to the app
// runtime under the page's token narrowed to the grant. statewalker-platform's old apps/sandbox
// demo rebuilt on the platform (ADR 2026-11-19-code-kinds-and-trust), in the fragment declaration
// API (ADR fragment-declaration-api, statewalker/statewalker-root#1012): its `Grants` adapter is the
// only gateway to its server part; the view's tab is its view type's.

import { adapter, defineFragment, Views } from "@statewalker/core.kernel";
import { ID } from "./api.js";
import { commands, offeredCommands } from "./commands.js";
import { checkGrant } from "./grant.js";
import { Grants, type GrantsApi } from "./grants.js";
import { server } from "./server.js";
import { views } from "./views.js";

export default defineFragment<typeof server>({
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
  contributes: () => [
    // the grant, as the caller
    adapter<GrantsApi, typeof server>(Grants, ({ server, workspace }) => ({
      grant: () => server.grant(),
      // checked here too: a grant this refuses is never kept, whoever asks
      setGrant: async (grant) =>
        server.setGrant(
          checkGrant(
            grant,
            offeredCommands(workspace).map((c) => c.id),
          ),
        ),
    })),
    ...views(),
    ...commands(),
  ],
});
