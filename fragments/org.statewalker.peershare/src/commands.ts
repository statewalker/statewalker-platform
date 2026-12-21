// PeerShare's commands, for the views, the menus and the JSON API, each one declaration with its
// menu item. None is exposed to agents. A refused Service fails `refused`, its reason with why in
// the interface language (`refusal.<reason>`).

import {
  type CommandScope,
  type CommandToken,
  type Ctx,
  command,
  fail,
  Views,
} from "@statewalker/core.kernel";
import {
  AddService,
  EditService,
  GetSharer,
  GUEST_TYPE,
  guestView,
  REFUSAL_REASONS,
  type Refusal,
  RemoveService,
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

/** The English of each refusal; the sidecar translates `refusal.<reason>`. */
export const REFUSALS: Record<Refusal, string> = {
  "needs-name": "A Service needs a name",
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

/** Runs a change of the caller's Sharer: a refusal from the server part fails `refused`, with
 * why in the interface language; any other error as it is. */
async function changing<T>(ctx: Ctx, token: Refusable, call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (e) {
    const message = String((e as Error)?.message ?? e);
    const reason = REFUSAL_REASONS.find((r) => message.includes(r));
    if (!reason) throw e;
    return fail(token, "refused", {
      reason,
      message: await ctx.t(`refusal.${reason}`, REFUSALS[reason]),
    });
  }
}

const draftOf = (input: ServiceDraft): ServiceDraft => ({
  name: input.name,
  kind: input.kind,
  target: input.target,
  ...(input.isDefault === undefined ? {} : { isDefault: input.isDefault }),
});

export const commands = () => [
  command(GetSharer, async (ctx) => ctx.get(Sharers).sharer(whose(ctx))),
  command(SetName, async (ctx, { name }) => ctx.get(Sharers).setName(whose(ctx), name)),
  command(AddService, async (ctx, args) =>
    changing(ctx, AddService, () => ctx.get(Sharers).add(whose(ctx), draftOf(args))),
  ),
  command(EditService, async (ctx, args) =>
    changing(ctx, EditService, () => ctx.get(Sharers).edit(whose(ctx), args.id, draftOf(args))),
  ),
  command(RemoveService, async (ctx, { id }) =>
    changing(ctx, RemoveService, () => ctx.get(Sharers).remove(whose(ctx), id)),
  ),
  command(ToggleService, async (ctx, { id, enabled }) =>
    changing(ctx, ToggleService, () => ctx.get(Sharers).toggle(whose(ctx), id, enabled)),
  ),
  command(SetDefault, async (ctx, { id }) =>
    changing(ctx, SetDefault, () => ctx.get(Sharers).setDefault(whose(ctx), id)),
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
    { menu: { menu: "view", group: "5", icon: "share-2" } },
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
    { menu: { menu: "view", group: "5", icon: "link" } },
  ),
];
