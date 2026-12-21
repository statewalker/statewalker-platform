// The assistant fragment's server part, its package's `./server` entry, built and loaded apart
// from the runtime half: each member's Chat view transcript, kept in the fragment's instance (one
// per app runtime), so the view survives the runtime's sleep. The session itself is the
// harness's (system.agents). `user` is whose session ("": the runtime's own work); a member never
// reaches another's (#324). It announces each change of a transcript as `TranscriptChanged`, and
// the Chat views reload.

import { changed, defineServer, type ServerOf } from "@statewalker/core.kernel";
import { type SessionEvent, TranscriptChanged, type TranscriptsApi } from "./api.js";

/** The events kept, the newest. */
const KEEP = 200;

/** Where `user`'s events are kept. The runtime's own keep the key the one shared session had. */
const key = (user: string) => (user ? `events/${user}` : "events");

const methods = {
  events: ({ kv }, user: string): SessionEvent[] => kv.get<SessionEvent[]>(key(user)) ?? [],
  append: ({ kv, emit }, user: string, added: SessionEvent[]): SessionEvent[] => {
    const events = [...(kv.get<SessionEvent[]>(key(user)) ?? []), ...added].slice(-KEEP);
    kv.put(key(user), events);
    emit(changed(TranscriptChanged, { user }));
    return events;
  },
  clear: ({ kv, emit }, user: string): SessionEvent[] => {
    kv.put(key(user), []);
    emit(changed(TranscriptChanged, { user }));
    return [];
  },
} satisfies ServerOf<TranscriptsApi>; // the gateway's methods, each with its context

export const server = defineServer(methods);
