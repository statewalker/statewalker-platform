// The tally fragment's server half: the count, kept in the fragment's instance, so it survives
// its sleep.

import { defineServer, type FragmentLink } from "@statewalker/core.kernel";

export const server = defineServer({
  count: ({ kv }): number => kv.get<number>("count") ?? 0,
  add: ({ kv }, n: number): number => {
    const count = (kv.get<number>("count") ?? 0) + n;
    kv.put("count", count);
    return count;
  },
  reset: ({ kv }): number => {
    kv.put("count", 0);
    return 0;
  },
});

export type Link = FragmentLink<typeof server>;
