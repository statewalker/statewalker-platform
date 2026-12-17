// The chat fragment's server half: the sessions and each one's events, kept in the fragment's
// instance (one per app runtime), so they survive the runtime's sleep.

import { defineServer, type FragmentLink, type Kv } from "@statewalker/core.kernel";
import type { ChatSession, SessionEvent } from "./api.js";

/** The events kept per session, the newest. */
const KEEP = 500;
const eventsKey = (id: string) => `events/${id}`;

const sessionsOf = (kv: Kv) => kv.get<ChatSession[]>("sessions") ?? [];
const found = (kv: Kv, id: string) => {
  const session = sessionsOf(kv).find((s) => s.id === id);
  if (!session) throw new Error(`No session "${id}"`);
  return session;
};
const save = (kv: Kv, session: ChatSession) =>
  kv.put(
    "sessions",
    sessionsOf(kv).map((s) => (s.id === session.id ? session : s)),
  );

export const server = defineServer({
  /** The sessions, the last changed first. */
  list: ({ kv }): ChatSession[] =>
    [...sessionsOf(kv)].sort((a, b) => b.updated - a.updated || b.id.localeCompare(a.id)),
  create: ({ kv }, title: string, now: number): ChatSession => {
    const n = (kv.get<number>("next") ?? 0) + 1;
    kv.put("next", n);
    const session = { id: `s${n}`, title, created: now, updated: now };
    kv.put("sessions", [...sessionsOf(kv), session]);
    kv.put(eventsKey(session.id), []);
    return session;
  },
  get: ({ kv }, id: string): ChatSession => found(kv, id),
  rename: ({ kv }, id: string, title: string, now: number): ChatSession => {
    const session = { ...found(kv, id), title, updated: now };
    save(kv, session);
    return session;
  },
  remove: ({ kv }, id: string): void => {
    found(kv, id);
    kv.put(
      "sessions",
      sessionsOf(kv).filter((s) => s.id !== id),
    );
    kv.delete(eventsKey(id));
  },
  events: ({ kv }, id: string): SessionEvent[] => {
    found(kv, id);
    return kv.get<SessionEvent[]>(eventsKey(id)) ?? [];
  },
  /** Adds a turn's events; an untitled session takes `title`. */
  append: ({ kv }, id: string, added: SessionEvent[], title: string, now: number): ChatSession => {
    const session = found(kv, id);
    const events = [...(kv.get<SessionEvent[]>(eventsKey(id)) ?? []), ...added].slice(-KEEP);
    kv.put(eventsKey(id), events);
    const next = { ...session, title: session.title || title, updated: now };
    save(kv, next);
    return next;
  },
});

export type Link = FragmentLink<typeof server>;
