// The PeerShare fragment's server half: each member's Sharer (the name Guests see and the
// Services), kept in the fragment's instance (one per app runtime), so it survives the runtime's
// sleep, announcing each change as `SharerChanged`. A runtime is shared by its members; a Sharer is its member's alone: every method takes
// whose (`user`), the principal the command acts for or the view was opened for.

import { changed, defineServer, type Kv, type ServerContext } from "@statewalker/core.kernel";
import { type ServiceDraft, type SharedService, type Sharer, SharerChanged } from "./api.js";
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

export const server = defineServer({
  sharer: ({ kv }, user: string): Sharer => load(kv, user),
  setName: (ctx, user: string, name: string): Sharer =>
    keep(ctx, user, { ...load(ctx.kv, user), name: name.trim() }),
  add: (ctx, user: string, draft: ServiceDraft): { id: string } => {
    const { sharer, id } = rules.add(load(ctx.kv, user), draft);
    keep(ctx, user, sharer);
    return { id };
  },
  edit: (ctx, user: string, id: string, draft: ServiceDraft): SharedService =>
    one(keep(ctx, user, rules.edit(load(ctx.kv, user), id, draft)), id),
  remove: (ctx, user: string, id: string): Sharer =>
    keep(ctx, user, rules.remove(load(ctx.kv, user), id)),
  toggle: (ctx, user: string, id: string, enabled: boolean): SharedService =>
    one(keep(ctx, user, rules.toggle(load(ctx.kv, user), id, enabled)), id),
  setDefault: (ctx, user: string, id: string): Sharer =>
    keep(ctx, user, rules.setDefault(load(ctx.kv, user), id)),
});
