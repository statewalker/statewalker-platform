// The hello fragment's server half: the count of greetings and the last name, kept in the
// fragment's own instance (one per app runtime), so they survive its sleep.

import { defineServer, type FragmentLink } from "@statewalker/core.kernel";
import type { Greetings } from "./api.js";

export const server = defineServer({
  greetings: ({ kv }): Greetings => ({
    count: kv.get<number>("count") ?? 0,
    last: kv.get<string>("last") ?? null,
  }),
  greet: ({ kv }, name: string): number => {
    const count = (kv.get<number>("count") ?? 0) + 1;
    kv.put("count", count);
    kv.put("last", name);
    return count;
  },
});

export type Settings = { greeting: string };
export type Link = FragmentLink<typeof server, Settings>;
