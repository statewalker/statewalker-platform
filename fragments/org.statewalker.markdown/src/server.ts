// The markdown fragment's server part (its Durable Object), its package's `./server` entry, built
// and loaded apart from the runtime half: the recently opened notes, in its instance's stored state. Its
// methods are checked against the gateway's interface (`ServerOf<RecentNotes>`).

import { defineServer, type ServerOf } from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";
import type { RecentNotes } from "./api.js";

/** Its stored state: the URIs of the notes opened last, the latest first. */
const state = { recent: s.array(s.string(), { default: [] }) };

const methods = {
  /** The list, as far as the call's principal may read it (all of it for the runtime's own
   * work): derived data is checked where it is kept (statewalker-root#740). */
  list: async ({ state, access }) => {
    const recent = state.get("recent");
    const seen = await access.check(recent);
    return recent.filter((uri) => seen[uri] !== "hidden");
  },
  opened: ({ state }, uri: string) => {
    const recent = [uri, ...state.get("recent").filter((u) => u !== uri)].slice(0, 5);
    state.put("recent", recent);
    return recent;
  },
} satisfies ServerOf<RecentNotes, typeof state>; // the gateway's methods, each with its context

export const server = defineServer(methods, { state });
