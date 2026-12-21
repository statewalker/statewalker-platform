// The chat fragment's server half, its package's `./server` entry, built and loaded apart from
// the runtime half: each member's sessions and each one's events, kept in the
// fragment's instance (one per app runtime), so they survive the runtime's sleep. A runtime is
// shared by its members; a session is its member's alone: every method takes whose (`user`), the
// principal the command acts for or the view was opened for. It announces each change of a
// member's sessions as `ChatsChanged`, and their views reload.

import { changed, defineServer, type Kv, type ServerOf } from "@statewalker/core.kernel";
import { type ChatSession, type ChatsApi, ChatsChanged, type SessionEvent } from "./api.js";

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

const methods = {
  /** A member's sessions, the last changed first. */
  list: ({ kv }, user: string): ChatSession[] =>
    [...sessionsOf(kv, user)].sort((a, b) => b.updated - a.updated || b.id.localeCompare(a.id)),
  create: ({ kv, emit }, user: string, title: string, now: number): ChatSession => {
    const n = (kv.get<number>("next") ?? 0) + 1;
    kv.put("next", n);
    const session = { id: `s${n}`, title, created: now, updated: now };
    kv.put(sessionsKey(user), [...sessionsOf(kv, user), session]);
    kv.put(eventsKey(user, session.id), []);
    emit(changed(ChatsChanged, { user, id: session.id }));
    return session;
  },
  get: ({ kv }, user: string, id: string): ChatSession => found(kv, user, id),
  /** A member's session; null for none of theirs with that id. */
  find: ({ kv }, user: string, id: string): ChatSession | null =>
    sessionsOf(kv, user).find((s) => s.id === id) ?? null,
  rename: ({ kv, emit }, user: string, id: string, title: string, now: number): ChatSession => {
    const session = { ...found(kv, user, id), title, updated: now };
    save(kv, user, session);
    emit(changed(ChatsChanged, { user, id }));
    return session;
  },
  remove: ({ kv, emit }, user: string, id: string): void => {
    found(kv, user, id);
    kv.put(
      sessionsKey(user),
      sessionsOf(kv, user).filter((s) => s.id !== id),
    );
    kv.delete(eventsKey(user, id));
    emit(changed(ChatsChanged, { user, id }));
  },
  events: ({ kv }, user: string, id: string): SessionEvent[] => {
    found(kv, user, id);
    return kv.get<SessionEvent[]>(eventsKey(user, id)) ?? [];
  },
  /** Adds a turn's events; an untitled session takes `title`. */
  append: (
    { kv, emit },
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
    emit(changed(ChatsChanged, { user, id }));
    return next;
  },
} satisfies ServerOf<ChatsApi>; // the gateway's methods, each with its context (and `get`)

export const server = defineServer(methods);
