// The markdown fragment's server part (its Durable Object), its package's `./server` entry, built
// and loaded apart from the runtime half: the recently opened notes, in its instance's kv. Its
// methods are checked against the gateway's interface (`ServerOf<RecentNotes>`).

import { defineServer, type ServerOf } from "@statewalker/core.kernel";
import type { RecentNotes } from "./api.js";

const methods = {
  /** The list, as far as the call's principal may read it (all of it for the runtime's own
   * work): derived data is checked where it is kept (statewalker-root#740). */
  list: async ({ kv, access }) => {
    const recent = kv.get<string[]>("recent") ?? [];
    const seen = await access.check(recent);
    return recent.filter((uri) => seen[uri] !== "hidden");
  },
  opened: ({ kv }, uri: string) => {
    const recent = [uri, ...(kv.get<string[]>("recent") ?? []).filter((u) => u !== uri)].slice(
      0,
      5,
    );
    kv.put("recent", recent);
    return recent;
  },
} satisfies ServerOf<RecentNotes>; // the gateway's methods, each with its context

export const server = defineServer(methods);
