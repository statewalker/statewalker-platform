// The markdown fragment's server half: the recently opened notes, in its instance's kv.

import { defineServer, type FragmentLink } from "@statewalker/core.kernel";

export const settings = { theme: "plain" };

export const server = defineServer({
  opened: ({ kv }, uri: string) => {
    const recent = [uri, ...(kv.get<string[]>("recent") ?? []).filter((u) => u !== uri)].slice(
      0,
      5,
    );
    kv.put("recent", recent);
    return recent;
  },
  /** The list, as far as the call's principal may read it (all of it for the runtime's own
   * work): derived data is checked where it is kept (statewalker-root#740). */
  recent: async ({ kv, access }) => {
    const recent = kv.get<string[]>("recent") ?? [];
    const seen = await access.check(recent);
    return recent.filter((uri) => seen[uri] !== "hidden");
  },
});

export type Link = FragmentLink<typeof server, typeof settings>;
