// The chat fragment's server half: each member's sessions and each one's events, kept in the
// fragment's instance (one per app runtime), so they survive the runtime's sleep. A runtime is
// shared by its members; a session is its member's alone: every method takes whose (`user`), the
// principal the command acts for or the view was opened for.

import { defineServer, type FragmentLink, type Kv } from "@statewalker/core.kernel";
import type { ChatSession, SessionEvent } from "./api.js";

/** The events kept per session, the newest. */
const KEEP = 500;
const sessionsKey = (user: string) => `sessions/${user}`;
const eventsKey = (user: string, id: string) => `events/${user}/${id}`;

const sessionsOf = (kv: Kv, user: string) => kv.get<ChatSession[]>(sessionsKey(user)) ?? [];
const found = (kv: Kv, user: string, id: string) => {
  const session = sessionsOf(kv, user).find((s) => s.id === id);
  if (!session) throw new Error(`No session "${id}"`);
  return session;
};
const save = (kv: Kv, user: string, session: ChatSession) =>
  kv.put(
    sessionsKey(user),
    sessionsOf(kv, user).map((s) => (s.id === session.id ? session : s)),
  );

export const server = defineServer({
  /** A member's sessions, the last changed first. */
  list: ({ kv }, user: string): ChatSession[] =>
    [...sessionsOf(kv, user)].sort((a, b) => b.updated - a.updated || b.id.localeCompare(a.id)),
  create: ({ kv }, user: string, title: string, now: number): ChatSession => {
    const n = (kv.get<number>("next") ?? 0) + 1;
    kv.put("next", n);
    const session = { id: `s${n}`, title, created: now, updated: now };
    kv.put(sessionsKey(user), [...sessionsOf(kv, user), session]);
    kv.put(eventsKey(user, session.id), []);
    return session;
  },
  get: ({ kv }, user: string, id: string): ChatSession => found(kv, user, id),
  rename: ({ kv }, user: string, id: string, title: string, now: number): ChatSession => {
    const session = { ...found(kv, user, id), title, updated: now };
    save(kv, user, session);
    return session;
  },
  remove: ({ kv }, user: string, id: string): void => {
    found(kv, user, id);
    kv.put(
      sessionsKey(user),
      sessionsOf(kv, user).filter((s) => s.id !== id),
    );
    kv.delete(eventsKey(user, id));
  },
  events: ({ kv }, user: string, id: string): SessionEvent[] => {
    found(kv, user, id);
    return kv.get<SessionEvent[]>(eventsKey(user, id)) ?? [];
  },
  /** Adds a turn's events; an untitled session takes `title`. */
  append: (
    { kv },
    user: string,
    id: string,
    added: SessionEvent[],
    title: string,
    now: number,
  ): ChatSession => {
    const session = found(kv, user, id);
    const events = [...(kv.get<SessionEvent[]>(eventsKey(user, id)) ?? []), ...added].slice(-KEEP);
    kv.put(eventsKey(user, id), events);
    const next = { ...session, title: session.title || title, updated: now };
    save(kv, user, next);
    return next;
  },
});

export type Link = FragmentLink<typeof server>;
