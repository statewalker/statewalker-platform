// The todos fragment's server half: the list, kept in the fragment's instance (one per app
// runtime), so it survives its sleep.

import { defineServer, type FragmentLink } from "@statewalker/core.kernel";

const itemsOf = (kv: { get<T>(k: string): T | undefined }) => kv.get<string[]>("items") ?? [];

export const server = defineServer({
  list: ({ kv }): string[] => itemsOf(kv),
  add: ({ kv }, text: string): string[] => {
    const items = [...itemsOf(kv), text];
    kv.put("items", items);
    return items;
  },
  clear: ({ kv }): string[] => {
    kv.put("items", []);
    return [];
  },
});

export type Link = FragmentLink<typeof server>;
