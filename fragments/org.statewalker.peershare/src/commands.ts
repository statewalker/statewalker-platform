// PeerShare's commands, for the views, the menus and the JSON API, each one declaration with its
// menu item. None is exposed to agents. A refused Service fails `refused`, its reason (the server
// part's answer, as data) with why in the interface language (`refusal.<reason>`).

import {
  type CommandScope,
  type CommandToken,
  type Ctx,
  command,
  fail,
  isFailed,
  Views,
  via,
} from "@statewalker/core.sdk";
import { confirmed, offerUndo } from "@statewalker/system.workbench/undo";
import {
  AddService,
  EditService,
  GetSharer,
  GUEST_TYPE,
  guestView,
  type Refusal,
  type RefusedDraft,
  RemoveService,
  RestoreService,
  type ServiceDraft,
  SetDefault,
  SetName,
  SHARER_TYPE,
  Sharers,
  ShowGuest,
  ShowSharer,
  sharerView,
  ToggleService,
} from "./api.js";
import { TEXTS } from "./texts.js";

/** The English of each refusal; the sidecar translates `refusal.<reason>`. */
export const REFUSALS: Record<Refusal, string> = {
  "needs-name": "A Service needs a name",
  "name-taken": "Another Service already has this name",
  "unknown-kind": "Choose how the Service is reached",
  "unknown-service": "No such Service",
  "not-a-url": "The address is not a URL",
  "not-http": "The address must start with http:// or https://",
  "needs-https": "A website must use https://",
  "needs-domain-name": "A website needs a domain name, not an address",
  "local-needs-bridge": "Something on this computer or network is shared through the local proxy",
  "remote-is-direct": "A website with a domain name is shared as a website",
  "not-local": "The local proxy reaches only this computer and its network",
};

/** Whose Sharer a command works on: its caller's. The runtime's own work (no caller: an
 * in-process call) has its own, "". */
export const whose = (scope: CommandScope): string =>
  scope.caller ? (scope.runtime.principal().user ?? "") : "";

/** A command that fails `refused`, whatever its arguments and result. */
// biome-ignore lint/suspicious/noExplicitAny: any arguments and result
type Refusable = CommandToken<any, any, { refused: { reason: Refusal; message: string } }>;

/** A change of the caller's Sharer: the server part's refusal (`failed("refused", { reason })`)
 * fails `refused`, with why in the interface language; any other error as it is. */
async function changing<T>(
  ctx: Ctx,
  token: Refusable,
  answer: Promise<T | RefusedDraft>,
): Promise<T> {
  const a = await answer;
  if (!isFailed(a)) return a;
  const { reason } = a["~failed"].data;
  return fail(token, "refused", {
    reason,
    message: await ctx.t(`refusal.${reason}`, REFUSALS[reason]),
  });
}

const draftOf = (input: ServiceDraft): ServiceDraft => ({
  name: input.name,
  kind: input.kind,
  target: input.target,
  ...(input.isDefault === undefined ? {} : { isDefault: input.isDefault }),
});

export const commands = [
  // pure forwards to the gateway, for the caller's own Sharer
  command(GetSharer, via(Sharers, "sharer"), { args: (_, ctx) => [whose(ctx)] }),
  command(SetName, via(Sharers, "setName"), { args: ({ name }, ctx) => [whose(ctx), name] }),
  command(AddService, async (ctx, args) =>
    changing(ctx, AddService, ctx.get(Sharers).add(whose(ctx), draftOf(args))),
  ),
  command(EditService, async (ctx, args) =>
    changing(ctx, EditService, ctx.get(Sharers).edit(whose(ctx), args.id, draftOf(args))),
  ),
  command(RemoveService, async (ctx, { id, confirm = true }) => {
    const sharers = ctx.get(Sharers);
    const sharer = await sharers.sharer(whose(ctx));
    const service = sharer.services.find((s) => s.id === id);
    if (
      service &&
      confirm &&
      !(await confirmed(ctx, {
        title: await ctx.t("service.remove.title", TEXTS["service.remove.title"], {
          name: service.name,
        }),
        message: await ctx.t("service.remove.message", TEXTS["service.remove.message"]),
        undo: true,
        yes: await ctx.t("service.remove.yes", TEXTS["service.remove.yes"]),
      }))
    )
      return sharer;
    const left = await changing(ctx, RemoveService, sharers.remove(whose(ctx), id));
    if (service)
      await offerUndo(
        ctx,
        await ctx.t("service.removed", TEXTS["service.removed"], { name: service.name }),
        RestoreService,
        { service },
      );
    return left;
  }),
  command(RestoreService, async (ctx, { service }) =>
    changing(ctx, RestoreService, ctx.get(Sharers).restore(whose(ctx), service)),
  ),
  command(ToggleService, async (ctx, { id, enabled }) =>
    changing(ctx, ToggleService, ctx.get(Sharers).toggle(whose(ctx), id, enabled)),
  ),
  command(SetDefault, async (ctx, { id }) =>
    changing(ctx, SetDefault, ctx.get(Sharers).setDefault(whose(ctx), id)),
  ),
  command(
    ShowSharer,
    async (ctx) => {
      const user = whose(ctx);
      return {
        surfaceId: await ctx
          .get(Views)
          .open({ id: sharerView(user), type: SHARER_TYPE, params: { user } }),
      };
    },
    { menu: { menu: "view", order: 2, icon: "share-2" } },
  ),
  command(
    ShowGuest,
    async (ctx) => {
      const user = whose(ctx);
      return {
        surfaceId: await ctx
          .get(Views)
          .open({ id: guestView(user), type: GUEST_TYPE, params: { user } }),
      };
    },
    { menu: { menu: "view", order: 3, icon: "user-plus" } },
  ),
];
