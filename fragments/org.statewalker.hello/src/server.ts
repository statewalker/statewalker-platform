// The hello fragment's server half: the greetings, in the fragment's own instance (one per app
// runtime), so the count survives its sleep.

import { defineServer, type FragmentLink } from "@statewalker/core.kernel";
import { type Greeting, MAX_NAME } from "./api.js";

export const server = defineServer({
  greetings: ({ kv }) => {
    const all = kv.get<Greeting[]>("greetings") ?? [];
    return { count: all.length, last: all.at(-1) ?? null };
  },
  greet: ({ kv }, name: unknown) => {
    if (typeof name !== "string" || name.trim() === "" || name.length > MAX_NAME)
      throw new TypeError(`name must be a non-empty string of at most ${MAX_NAME} characters`);
    const greeting: Greeting = { name: name.trim(), at: Date.now() };
    const all = [...(kv.get<Greeting[]>("greetings") ?? []), greeting];
    kv.put("greetings", all);
    return { message: `Hello, ${greeting.name}!`, count: all.length };
  },
});

export type Link = FragmentLink<typeof server>;
