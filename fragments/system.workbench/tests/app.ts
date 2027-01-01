// The workbench fragment's test application (statewalker-platform#338): system.workbench, what it
// requires (system.l10n) and a test fragment whose commands notify through the `Workbench`
// adapter, as a fragment's own code does: to everyone, to one member, and per member with what
// each may see (#415). Driven through the runtime's command API at the edge.

import type { Port } from "@statewalker/core.host";
import { testApplication } from "@statewalker/core.host.node/testing";
import { command, defineFragment, setting, Views, viewType } from "@statewalker/core.sdk";
import { declare, s } from "@statewalker/core.sdk/schema";
import l10n from "@statewalker/system.l10n";
import { NOTICE_CHOICES, NOTICES_GROUP, Workbench } from "../src/api.js";
import workbench from "../src/index.js";

export const NOTIFIER = "test.notifier";
const { command: token } = declare(NOTIFIER);

const Ok = s.object({ ok: s.literal(true) });

/** A text to everyone, or (`user`) to one member. */
export const NotifyTo = token("to", {
  title: "Notify",
  input: s.object({
    message: s.string({ description: "What it says" }),
    user: s.optional(s.string({ description: "The member it is for alone" })),
    key: s.optional(s.string({ description: "What it is about" })),
  }),
  output: Ok,
});
/** Takes back the one of `key`. */
export const Withdraw = token("withdraw", {
  title: "Withdraw",
  input: s.object({ key: s.string(), user: s.optional(s.string()) }),
  output: Ok,
});
/** A text to everyone, shown as the notifier's `kind` setting says. */
export const NotifyKind = token("kind", {
  title: "Notify of a kind",
  input: s.object({ message: s.string({ description: "What it says" }) }),
  output: Ok,
});
/** To each member who may see `uri`: a text naming them; nobody else is told. */
export const NotifySeen = token("seen", {
  title: "Notify those who see",
  input: s.object({ uri: s.string({ description: "What they must see" }) }),
  output: Ok,
});

/** Shows a view of the caller's own. */
export const ShowOwn = token("show-own", {
  title: "Show",
  input: s.object({}),
  output: s.object({ surfaceId: s.string() }),
});

/** A command for those who may write, in a menu; and one for whoever reads. */
export const Change = token("change", {
  title: "Change",
  input: s.object({}),
  output: Ok,
});
export const Look = token("look", {
  title: "Look",
  access: "read",
  input: s.object({}),
  output: s.object({ surfaceId: s.string() }),
});
/** Asks the caller, on a page of theirs. */
export const AskOne = token("ask-one", {
  title: "Ask",
  access: "read",
  input: s.object({}),
  output: s.object({ choice: s.string() }),
});

const notifier = defineFragment({
  id: NOTIFIER,
  title: "Notifier",
  requires: [Workbench],
  settings: { kind: "toast" },
  contributes: [
    setting({
      key: "kind",
      group: NOTICES_GROUP,
      title: "Something happens",
      type: "choice",
      choices: NOTICE_CHOICES,
    }),
    viewType({ type: "test.notifier/own", title: "Own", data: [], components: () => [] }),
    command(ShowOwn, async (ctx) => {
      const { user } = ctx.runtime.principal({ caller: ctx.caller });
      const ref = { id: `own-${user}`, type: "test.notifier/own", params: { user } };
      return { surfaceId: await ctx.get(Views).open(ref) };
    }),
    command(Change, async () => ({ ok: true as const }), {
      menu: { menu: "file", title: "Change" },
    }),
    command(
      Look,
      async (ctx) => {
        const { user } = ctx.runtime.principal({ caller: ctx.caller });
        const ref = { id: `look-${user}`, type: "test.notifier/own", params: { user } };
        return { surfaceId: await ctx.get(Views).open(ref) };
      },
      { menu: { menu: "file", title: "Look" } },
    ),
    command(AskOne, async (ctx) => {
      const { user } = ctx.runtime.principal({ caller: ctx.caller });
      const { choice } = await ctx.get(Workbench).ask({
        ...(user ? { answeredBy: user } : {}),
        title: "Which one?",
        choices: [{ id: "first", label: "The first" }],
      });
      return { choice };
    }),
    command(NotifyKind, async (ctx, { message }) => {
      ctx.get(Workbench).notify("info", message, { setting: `${NOTIFIER}/kind` });
      return { ok: true as const };
    }),
    command(Withdraw, async (ctx, { key, user }) => {
      ctx.get(Workbench).withdraw(key, user);
      return { ok: true as const };
    }),
    command(NotifyTo, async (ctx, { message, user, key }) => {
      ctx.get(Workbench).notify("info", message, {
        ...(user ? { user } : {}),
        ...(key ? { key } : {}),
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
  /** `run`, as another member. */
  runAs(user: string, command: { id: string } | string, args?: object): Promise<unknown>;
  call(method: string, ...args: unknown[]): Promise<unknown>;
  /** A subscriber connection to the view hub, as `user` (core.host/testing's Port). */
  connect(user?: string): Promise<Port>;
  /** The runtime goes to sleep; the next call wakes it from its storage. */
  sleep(): void;
}

/** The runtime, owned by alice, shared with bob as an editor. */
export async function start(): Promise<App> {
  const app = await testApplication([workbench, l10n, notifier], { owner: "alice" });
  await app.call("share", "bob", "editor");
  return app;
}
