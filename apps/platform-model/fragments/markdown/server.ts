// The markdown fragment's server half: the recently opened notes, in its instance's kv.

import { defineServer, type FragmentLink } from "../../src/model/fragment.ts";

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
  recent: ({ kv }) => kv.get<string[]>("recent") ?? [],
});

export type Link = FragmentLink<typeof server, typeof settings>;
