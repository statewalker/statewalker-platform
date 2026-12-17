// The assistant fragment's server half: the session's events, kept in the fragment's instance (one
// per app runtime), so a session survives the runtime's sleep.

import { defineServer, type FragmentLink } from "@statewalker/core.kernel";
import type { Decision, SessionEvent } from "./api.js";

/** The events kept, the newest. */
const KEEP = 200;

export const server = defineServer({
  events: ({ kv }): SessionEvent[] => kv.get<SessionEvent[]>("events") ?? [],
  append: ({ kv }, added: SessionEvent[]): SessionEvent[] => {
    const events = [...(kv.get<SessionEvent[]>("events") ?? []), ...added].slice(-KEEP);
    kv.put("events", events);
    return events;
  },
  clear: ({ kv }): SessionEvent[] => {
    kv.put("events", []);
    return [];
  },
});

export type Settings = {
  "policy-read": Decision;
  "policy-write": Decision;
  "policy-admin": Decision;
};
export type Link = FragmentLink<typeof server, Settings>;
