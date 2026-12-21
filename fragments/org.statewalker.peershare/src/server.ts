// The PeerShare fragment's server part, its package's `./server` entry, built and loaded apart
// from the runtime half: each member's Sharer (the name Guests see and the Services), kept in the
// fragment's instance (one per app runtime), so it survives the runtime's sleep, announcing each
// change as `SharerChanged`. A runtime is shared by its members; a Sharer is its member's alone:
// every method takes whose (`user`), the principal the command acts for or the view was opened
// for. A refused draft is answered as data, `failed("refused", { reason })`: an error crossing
// RPC keeps none of its fields.

import {
  changed,
  defineServer,
  failed,
  type Kv,
  type ServerContext,
  type ServerOf,
} from "@statewalker/core.kernel";
import {
  type RefusedDraft,
  type ServiceDraft,
  type SharedService,
  type Sharer,
  SharerChanged,
  type SharersApi,
} from "./api.js";
import * as rules from "./services.js";

const key = (user: string) => `sharer/${user}`;
const load = (kv: Kv, user: string): Sharer => kv.get<Sharer>(key(user)) ?? rules.EMPTY;
/** Keeps `user`'s Sharer, and announces it (`SharerChanged`): the views that declare it reload. */
const keep = ({ kv, emit }: ServerContext, user: string, sharer: Sharer): Sharer => {
  kv.put(key(user), sharer);
  emit(changed(SharerChanged, { user }));
  return sharer;
};
const one = (sharer: Sharer, id: string) =>
  sharer.services.find((s) => s.id === id) as SharedService;

/** `change`'s answer, or the reason the rules refused it, as data. */
function refusable<T>(change: () => T): T | RefusedDraft {
  try {
    return change();
  } catch (e) {
    if (e instanceof rules.Refused) return failed("refused", { reason: e.reason });
    throw e;
  }
}

const methods = {
  sharer: ({ kv }, user: string): Sharer => load(kv, user),
  setName: (ctx, user: string, name: string): Sharer =>
    keep(ctx, user, { ...load(ctx.kv, user), name: name.trim() }),
  add: (ctx, user: string, draft: ServiceDraft) =>
    refusable(() => {
      const { sharer, id } = rules.add(load(ctx.kv, user), draft);
      keep(ctx, user, sharer);
      return { id };
    }),
  edit: (ctx, user: string, id: string, draft: ServiceDraft) =>
    refusable(() => one(keep(ctx, user, rules.edit(load(ctx.kv, user), id, draft)), id)),
  remove: (ctx, user: string, id: string) =>
    refusable(() => keep(ctx, user, rules.remove(load(ctx.kv, user), id))),
  toggle: (ctx, user: string, id: string, enabled: boolean) =>
    refusable(() => one(keep(ctx, user, rules.toggle(load(ctx.kv, user), id, enabled)), id)),
  setDefault: (ctx, user: string, id: string) =>
    refusable(() => keep(ctx, user, rules.setDefault(load(ctx.kv, user), id))),
} satisfies ServerOf<SharersApi>; // the gateway's methods, each with its context

export const server = defineServer(methods);
