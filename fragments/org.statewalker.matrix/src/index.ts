// The Matrix launcher (statewalker/statewalker-root#1039): one command and one view. The view
// frames the Matrix client of cellb.dev's `apps/matrix` on the client's own origin, with the
// homeserver as its `?hs=`; its panel (client/client.tsx) first asks the homeserver whether it
// answers, and otherwise names the command that starts it. The homeserver is not run here: it is
// the unchanged matrix-workers app on CellB (`pnpm matrix node` or `pnpm matrix browser`). No
// server part: the settings are all the state.

import {
  command,
  defineFragment,
  provide,
  setting,
  settingsGroup,
  Views,
  viewType,
} from "@statewalker/core.sdk";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource, ShowSettings } from "@statewalker/system.workbench/api";
import {
  CLIENT_SETTING,
  frameUrl,
  HOMESERVER_SETTING,
  ID,
  MATRIX_PANEL,
  MATRIX_TYPE,
  MATRIX_VIEW,
  ShowMatrix,
  START_COMMAND,
} from "./api.js";
import { matrixHelp } from "./help.js";
import { labels } from "./texts.js";

/** The client's and the homeserver's addresses from the settings, and the address framed. */
async function addresses(ctx: { setting<T = unknown>(key: string): Promise<T> }) {
  const client = String((await ctx.setting<string>(CLIENT_SETTING)) ?? "").trim();
  const homeserver = String((await ctx.setting<string>(HOMESERVER_SETTING)) ?? "");
  return {
    client,
    homeserver: homeserver.trim().replace(/\/+$/, ""),
    frame: frameUrl(client, homeserver) ?? "",
    command: START_COMMAND,
  };
}

export default defineFragment({
  id: ID,
  title: "Matrix",
  // none: no address of a chat is known until someone gives it
  settings: { [CLIENT_SETTING]: "", [HOMESERVER_SETTING]: "" },
  requires: [L10n, Views],
  // its client half: the Matrix view's panel (client/client.tsx)
  client: { source: "../client/client.tsx", components: [MATRIX_PANEL] },
  contributes: [
    command(
      ShowMatrix,
      async (ctx) => ({
        surfaceId: await ctx.get(Views).open({ id: MATRIX_VIEW, type: MATRIX_TYPE }),
      }),
      { menu: { menu: "view", group: "sharing", order: 4, icon: "messages-square" } },
    ),

    // the Matrix view: the client's address and the homeserver's, read from the settings at each
    // load and at Retry (a setting changed since is taken; `checks` moves on, so the panel asks the
    // homeserver again)
    viewType({
      type: MATRIX_TYPE,
      title: "Matrix",
      icon: "messages-square",
      data: ["labels", "client", "homeserver", "frame", "command", "checks"],
      async load(object, ctx) {
        object.data.labels = await labels(ctx);
        Object.assign(object.data, await addresses(ctx));
        object.data.checks ??= 0;
      },
      components: () => [{ id: "root", component: MATRIX_PANEL }],
      actions: {
        /** Opens the settings of the two addresses. */
        async settings({ ctx }) {
          await ctx.runtime.run(ShowSettings, { group: `${ID}/matrix` });
        },
        /** Reads the settings again and asks the homeserver again. */
        async refresh({ object, ctx }) {
          Object.assign(object.data, await addresses(ctx));
          object.data.checks = Number(object.data.checks ?? 0) + 1;
        },
      },
    }),

    provide(HelpSource, { level: "workspace", create: () => ({ help: () => matrixHelp }) }),
    settingsGroup({ id: `${ID}/matrix`, title: "Matrix", icon: "messages-square", order: 60 }),
    setting({
      key: CLIENT_SETTING,
      group: `${ID}/matrix`,
      title: "Client",
      description: "The web page of the Matrix client to show, such as https://chat.example.com",
      type: "string",
    }),
    setting({
      key: HOMESERVER_SETTING,
      group: `${ID}/matrix`,
      title: "Homeserver",
      description:
        "The server of your account, such as https://matrix.example.com; empty: the client's own",
      type: "string",
    }),
  ],
});
