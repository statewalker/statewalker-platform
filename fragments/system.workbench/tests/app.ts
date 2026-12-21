// The workbench fragment's test application (statewalker-platform#338): system.workbench, what it
// requires (system.l10n) and a test fragment whose commands notify through the `Workbench`
// adapter, as a fragment's own code does: to everyone, to one member, and per member with what
// each may see (#415). Driven through the runtime's command API at the edge.

import type { Port } from "@statewalker/core.app-runtime";
import { testApplication } from "@statewalker/core.host.node/testing";
import { command, commandToken, defineFragment } from "@statewalker/core.kernel";
import l10n from "@statewalker/system.l10n";
import { toStandardJsonSchema as json } from "@valibot/to-json-schema";
import * as v from "valibot";
import { Workbench } from "../src/api.js";
import workbench from "../src/index.js";

export const NOTIFIER = "test.notifier";

const Ok = json(v.object({ ok: v.literal(true) }));

/** A text to everyone, or (`user`) to one member. */
export const NotifyTo = commandToken(`${NOTIFIER}/to`, {
  title: "Notify",
  input: json(
    v.object({
      message: v.pipe(v.string(), v.description("What it says")),
      user: v.optional(v.pipe(v.string(), v.description("The member it is for alone"))),
    }),
  ),
  output: Ok,
});
/** To each member who may see `uri`: a text naming them; nobody else is told. */
export const NotifySeen = commandToken(`${NOTIFIER}/seen`, {
  title: "Notify those who see",
  input: json(v.object({ uri: v.pipe(v.string(), v.description("What they must see")) })),
  output: Ok,
});

const notifier = defineFragment({
  id: NOTIFIER,
  version: "1.0.0",
  title: "Notifier",
  requires: [Workbench],
  contributes: () => [
    command(NotifyTo, async (ctx, { message, user }) => {
      ctx.get(Workbench).notify("info", message, {
        ...(user ? { user } : {}),
        actions: [{ label: "Again", command: NotifyTo.id, args: { message: "again" } }],
      });
      return { ok: true as const };
    }),
    command(NotifySeen, async (ctx, { uri }) => {
      ctx
        .get(Workbench)
        .notify("warning", ({ user, sees }) => (sees(uri) ? `${user} sees it` : undefined));
      return { ok: true as const };
    }),
  ],
});

/** The test application as its tests drive it. */
export interface App {
  run(command: { id: string } | string, args?: object): Promise<unknown>;
  call(method: string, ...args: unknown[]): Promise<unknown>;
  /** A subscriber connection to the view hub, as `user` (core.app-runtime/testing's Port). */
  connect(user?: string): Promise<Port>;
}

/** The runtime, owned by alice, shared with bob as an editor. */
export async function start(): Promise<App> {
  const app = await testApplication([workbench, l10n, notifier], { owner: "alice" });
  await app.call("share", "bob", "editor");
  return app;
}
