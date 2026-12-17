// The PeerShare fragment's server half: each member's Sharer (the name Guests see and the
// Services), kept in the fragment's instance (one per app runtime), so it survives the runtime's
// sleep. A runtime is shared by its members; a Sharer is its member's alone: every method takes
// whose (`user`), the principal the command acts for or the view was opened for.

import { defineServer, type FragmentLink, type Kv } from "@statewalker/core.kernel";
import type { ServiceDraft, Settings, SharedService, Sharer } from "./api.js";
import * as rules from "./services.js";

const key = (user: string) => `sharer/${user}`;
const load = (kv: Kv, user: string): Sharer => kv.get<Sharer>(key(user)) ?? rules.EMPTY;
const keep = (kv: Kv, user: string, sharer: Sharer): Sharer => {
  kv.put(key(user), sharer);
  return sharer;
};
const one = (sharer: Sharer, id: string) =>
  sharer.services.find((s) => s.id === id) as SharedService;

export const server = defineServer({
  sharer: ({ kv }, user: string): Sharer => load(kv, user),
  setName: ({ kv }, user: string, name: string): Sharer =>
    keep(kv, user, { ...load(kv, user), name: name.trim() }),
  add: ({ kv }, user: string, draft: ServiceDraft): { id: string } => {
    const { sharer, id } = rules.add(load(kv, user), draft);
    keep(kv, user, sharer);
    return { id };
  },
  edit: ({ kv }, user: string, id: string, draft: ServiceDraft): SharedService =>
    one(keep(kv, user, rules.edit(load(kv, user), id, draft)), id),
  remove: ({ kv }, user: string, id: string): Sharer =>
    keep(kv, user, rules.remove(load(kv, user), id)),
  toggle: ({ kv }, user: string, id: string, enabled: boolean): SharedService =>
    one(keep(kv, user, rules.toggle(load(kv, user), id, enabled)), id),
  setDefault: ({ kv }, user: string, id: string): Sharer =>
    keep(kv, user, rules.setDefault(load(kv, user), id)),
});

export type Link = FragmentLink<typeof server, Settings>;
