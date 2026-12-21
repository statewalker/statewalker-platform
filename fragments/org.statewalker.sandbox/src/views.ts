// The sandbox view: one object per runtime. Its grant panel (the client half's SandboxGrant) shows
// the grant, "none" for each empty part, and the commands a sandbox may be offered, unchecked until
// granted; its script panel (SandboxScript) runs a script in the sandbox's iframe, under the grant.
// Its tab's title and icon are the view type's; it reloads when the grant changes.

import { viewType } from "@statewalker/core.kernel";
import { bind, column, text } from "@statewalker/core.kernel/a2ui";
import { GrantChanged, SANDBOX_TYPE, SetGrant } from "./api.js";
import { grantState } from "./commands.js";

export const views = () => [
  viewType({
    type: SANDBOX_TYPE,
    title: "Sandbox",
    icon: "app-window",
    on: [GrantChanged],
    data: ["grant", "revision", "offered", "status"],
    async load(object, ctx) {
      const { grant, revision, offered } = await grantState(ctx);
      object.data.grant = grant;
      object.data.revision = revision;
      object.data.offered = offered;
      object.data.status ??= "";
    },
    components: () => [
      column("root", ["title", "grant", "script", "status"]),
      text("title", bind("/title"), "h4"),
      // the client half's components: the grant panel and the script
      { id: "grant", component: "SandboxGrant" },
      { id: "script", component: "SandboxScript" },
      text("status", bind("/status"), "caption"),
    ],
    actions: {
      /** A new grant from the grant panel; a refused one says why in the status. */
      async grant({ object, input, ctx }) {
        try {
          await ctx.runtime.run(SetGrant, {
            ...(typeof input.folder === "string" && input.folder ? { folder: input.folder } : {}),
            commands: Array.isArray(input.commands) ? input.commands.map(String) : [],
            network: Array.isArray(input.network) ? input.network.map(String) : [],
          });
          object.data.status = "";
        } catch (error) {
          object.data.status = (error as Error).message;
        }
      },
    },
  }),
];
