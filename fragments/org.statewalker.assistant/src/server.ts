// The assistant fragment's server half: each member's Chat view transcript, kept in the fragment's
// instance (one per app runtime), so the view survives the runtime's sleep. The session itself is
// the harness's (system.agents). `user` is whose
// session ("": the runtime's own work); a member never reaches another's (#324).

import { defineServer, type FragmentLink } from "@statewalker/core.kernel";
import type { Decision, SessionEvent } from "./api.js";

/** The events kept, the newest. */
const KEEP = 200;

/** Where `user`'s events are kept. The runtime's own keep the key the one shared session had. */
const key = (user: string) => (user ? `events/${user}` : "events");

export const server = defineServer({
  events: ({ kv }, user: string): SessionEvent[] => kv.get<SessionEvent[]>(key(user)) ?? [],
  append: ({ kv }, user: string, added: SessionEvent[]): SessionEvent[] => {
    const events = [...(kv.get<SessionEvent[]>(key(user)) ?? []), ...added].slice(-KEEP);
    kv.put(key(user), events);
    return events;
  },
  clear: ({ kv }, user: string): SessionEvent[] => {
    kv.put(key(user), []);
    return [];
  },
});

export type Settings = {
  "policy-read": Decision;
  "policy-write": Decision;
  "policy-admin": Decision;
};
export type Link = FragmentLink<typeof server, Settings>;
