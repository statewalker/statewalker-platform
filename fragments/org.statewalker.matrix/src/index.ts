// The Matrix launcher (statewalker/statewalker-root#1039): one command and one view. The view
// frames the Matrix client of cellb.dev's `apps/matrix` on the client's own origin, with the
// homeserver as its `?hs=`; its panel (client/client.tsx) first asks the homeserver whether it
// answers, and otherwise names the command that starts it. The homeserver is not run here: it is
// the unchanged matrix-workers app on CellB (`pnpm matrix node` or `pnpm matrix browser`). No
// server part: the settings are all the state.

import {
  type AdapterToken,
  type ApplicationStatus,
  adapter,
  command,
  defineFragment,
  forward,
  setting,
  settingsGroup,
  Views,
  viewType,
} from "@statewalker/core.sdk";
import { L10n } from "@statewalker/system.l10n/api";
import {
  CLIENT_SETTING,
  DEFAULT_CLIENT,
  DEFAULT_HOMESERVER,
  frameUrl,
  HOMESERVER_SETTING,
  ID,
  MATRIX_PANEL,
  MATRIX_TYPE,
  MATRIX_VIEW,
  MatrixChanged,
  MatrixServer,
  SetMatrixSecret,
  ShowMatrix,
  START_COMMAND,
  StartMatrix,
  StopMatrix,
} from "./api.js";
import { matrix } from "./application.js";
import { labels } from "./texts.js";

/** The client's and the homeserver's addresses from the settings, and the address framed. */
async function addresses(ctx: {
  setting<T = unknown>(key: string): Promise<T>;
  get<T>(token: AdapterToken<T>): T;
}) {
  const application = await ctx.get(MatrixServer).status();
  const client = String((await ctx.setting<string>(CLIENT_SETTING)) ?? DEFAULT_CLIENT);
  const set = String((await ctx.setting<string>(HOMESERVER_SETTING)) ?? DEFAULT_HOMESERVER);
  // the fragment's own homeserver, unless the setting names another
  const homeserver = application && set === DEFAULT_HOMESERVER ? application.origin : set;
  return {
    application,
    client,
    homeserver: homeserver.trim().replace(/\/+$/, ""),
    frame: frameUrl(client, homeserver) ?? "",
    command: START_COMMAND,
  };
}

const brief = (status: ApplicationStatus | null) => {
  if (!status) throw new Error("This host runs no external applications");
  if (status.state === "failed") throw new Error(`The Matrix server failed: ${status.error}`);
  return { state: status.state, origin: status.origin };
};

export default defineFragment({
  id: ID,
  title: "Matrix",
  application: matrix,
  settings: { [CLIENT_SETTING]: DEFAULT_CLIENT, [HOMESERVER_SETTING]: DEFAULT_HOMESERVER },
  requires: [L10n, Views],
  // its client half: the Matrix view's panel (client/client.tsx)
  client: { source: "../client/client.tsx", components: [MATRIX_PANEL] },
  contributes: [
    adapter(MatrixServer, forward("status", "start", "stop", "secret")),
    command(StartMatrix, async (ctx) => brief(await ctx.get(MatrixServer).start())),
    command(StopMatrix, async (ctx) => brief(await ctx.get(MatrixServer).stop())),
    command(SetMatrixSecret, async (ctx, { name, value }) =>
      brief(await ctx.get(MatrixServer).secret(name, value)),
    ),
    command(
      ShowMatrix,
      async (ctx) => ({
        surfaceId: await ctx.get(Views).open({ id: MATRIX_VIEW, type: MATRIX_TYPE }),
      }),
      { menu: { menu: "view", group: "5", icon: "messages-square" } },
    ),

    // the Matrix view: the client's address and the homeserver's, read from the settings at each
    // load and at Retry (a setting changed since is taken; `checks` moves on, so the panel asks the
    // homeserver again)
    viewType({
      type: MATRIX_TYPE,
      title: "Matrix",
      icon: "messages-square",
      on: [MatrixChanged],
      data: ["application", "labels", "client", "homeserver", "frame", "command", "checks"],
      async load(object, ctx) {
        object.data.labels = await labels(ctx);
        Object.assign(object.data, await addresses(ctx));
        object.data.checks ??= 0;
      },
      components: () => [{ id: "root", component: MATRIX_PANEL }],
      actions: {
        /** Reads the settings again and asks the homeserver again. */
        async refresh({ object, ctx }) {
          Object.assign(object.data, await addresses(ctx));
          object.data.checks = Number(object.data.checks ?? 0) + 1;
        },
        async start({ ctx }) {
          await ctx.runtime.run(StartMatrix, {});
        },
        async stop({ ctx }) {
          await ctx.runtime.run(StopMatrix, {});
        },
      },
    }),

    settingsGroup({ id: `${ID}/matrix`, title: "Matrix", order: 60 }),
    setting({
      key: CLIENT_SETTING,
      group: `${ID}/matrix`,
      title: "Client",
      description: "The address of the Matrix client page (cellb.dev apps/matrix)",
      type: "string",
    }),
    setting({
      key: HOMESERVER_SETTING,
      group: `${ID}/matrix`,
      title: "Homeserver",
      description: "The Matrix homeserver the client uses; empty: the client's own origin",
      type: "string",
    }),
  ],
});
