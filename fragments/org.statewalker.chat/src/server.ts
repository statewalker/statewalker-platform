// The chat fragment's server half, its package's `./server` entry, built and loaded apart from
// the runtime half: each member's sessions and each one's events, kept in the
// fragment's instance (one per app runtime), so they survive the runtime's sleep. A runtime is
// shared by its members; a session is its member's alone: every method takes whose (`user`), the
// principal the command acts for or the view was opened for. It announces each change of a
// member's sessions as `ChatsChanged`, and their views reload.

import { changed, defineServer, type ServerContext, type ServerOf } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import { EventSchema, type RunChanges } from "@statewalker/fragment.assistant/api";
import {
  type ChatSession,
  type ChatsApi,
  ChatsChanged,
  type FoundSession,
  type Mode,
  type Rests,
  type SessionEvent,
} from "./api.js";
import { passageOf } from "./find.js";

/** The events kept per session, the newest. */
const KEEP = 500;

const Session = s.object({
  id: s.string(),
  title: s.string(),
  created: s.number(),
  updated: s.number(),
  about: s.optional(s.string()),
  rests: s.optional(
    s.object({ collection: s.string(), title: s.string(), without: s.array(s.string()) }),
  ),
  own: s.optional(s.literal(true)),
  mode: s.optional(s.literal("plan")),
});

/** Its stored state: each member's sessions (`sessions/<user>`), each session's events
 * (`events/<user>/<id>`), and the sequence the sessions' ids come from. */
const state = {
  sessions: s.map(s.array(Session, { default: [] })),
  events: s.map(s.array(EventSchema, { default: [] })),
  next: s.integer({ default: 0 }),
};
type Ctx = ServerContext<typeof state>;

const sessionsOf = ({ state }: Ctx, user: string) => state.map("sessions").get(user);
const eventsOf = ({ state }: Ctx) => state.map("events");
const found = (ctx: Ctx, user: string, id: string) => {
  const session = sessionsOf(ctx, user).find((s) => s.id === id);
  if (!session) throw new Error(`No session "${id}"`);
  return session;
};
const save = (ctx: Ctx, user: string, session: ChatSession) =>
  ctx.state.map("sessions").put(
    user,
    sessionsOf(ctx, user).map((s) => (s.id === session.id ? session : s)),
  );

const methods = {
  /** A member's sessions, the last changed first. */
  list: (ctx, user: string): ChatSession[] =>
    [...sessionsOf(ctx, user)].sort((a, b) => b.updated - a.updated || b.id.localeCompare(a.id)),
  /** The member's sessions that hold `query` in their title, or in what they or the agent said
   * (a tool call's arguments are not what was said): each with its newest passage. */
  search: (ctx, user: string, query: string): FoundSession[] =>
    methods.list(ctx, user).flatMap(({ id, title }) => {
      const said = eventsOf(ctx).get(`${user}/${id}`);
      for (const { role, text } of said.reverse()) {
        const passage = role === "tool" ? undefined : passageOf(text, query);
        if (passage) return [{ id, passage }];
      }
      return passageOf(title, query) ? [{ id }] : [];
    }),
  create: (ctx, user: string, title: string, now: number, about?: string): ChatSession => {
    const { state, emit } = ctx;
    const there = about && sessionsOf(ctx, user).find((s) => s.about === about);
    if (there) return there;
    const n = state.get("next") + 1;
    state.put("next", n);
    const session = { id: `s${n}`, title, created: now, updated: now, ...(about ? { about } : {}) };
    state.map("sessions").put(user, [...sessionsOf(ctx, user), session]);
    eventsOf(ctx).put(`${user}/${session.id}`, []);
    emit(changed(ChatsChanged, { user, id: session.id }));
    return session;
  },
  get: (ctx, user: string, id: string): ChatSession => found(ctx, user, id),
  /** A member's session; null for none of theirs with that id. */
  find: (ctx, user: string, id: string): ChatSession | null =>
    sessionsOf(ctx, user).find((s) => s.id === id) ?? null,
  rename: (ctx, user: string, id: string, title: string, now: number): ChatSession => {
    const session = { ...found(ctx, user, id), title, updated: now };
    save(ctx, user, session);
    ctx.emit(changed(ChatsChanged, { user, id }));
    return session;
  },
  /** What it rests on; null: every document. It is no message: its place in the list stays. */
  rest: (ctx, user: string, id: string, rests: Rests | null): ChatSession => {
    const { rests: _, ...bare } = found(ctx, user, id);
    const session = rests ? { ...bare, rests } : bare;
    save(ctx, user, session);
    ctx.emit(changed(ChatsChanged, { user, id }));
    return session;
  },
  /** What its next messages are for. It is no message either. */
  mode: (ctx, user: string, id: string, mode: Mode): ChatSession => {
    const { mode: was = "build", ...bare } = found(ctx, user, id);
    const session = mode === "plan" ? { ...bare, mode } : bare;
    if (mode === was) return session;
    save(ctx, user, session);
    ctx.emit(changed(ChatsChanged, { user, id }));
    return session;
  },
  remove: (ctx, user: string, id: string): void => {
    found(ctx, user, id);
    ctx.state.map("sessions").put(
      user,
      sessionsOf(ctx, user).filter((s) => s.id !== id),
    );
    eventsOf(ctx).delete(`${user}/${id}`);
    ctx.emit(changed(ChatsChanged, { user, id }));
  },
  events: (ctx, user: string, id: string): SessionEvent[] => {
    found(ctx, user, id);
    return eventsOf(ctx).get(`${user}/${id}`);
  },
  /** Adds `events` to the member's `own` session, made when there is none. Those it holds already
   * are left out: a take-over cut short is done again. */
  adopt: (ctx, user: string, events: SessionEvent[], title: string, now: number): ChatSession => {
    const { state } = ctx;
    let own = sessionsOf(ctx, user).find((s) => s.own);
    if (!own) {
      const n = state.get("next") + 1;
      state.put("next", n);
      own = { id: `s${n}`, title, created: events[0]?.at ?? now, updated: now, own: true };
      state.map("sessions").put(user, [...sessionsOf(ctx, user), own]);
    }
    const there = new Set(
      eventsOf(ctx)
        .get(`${user}/${own.id}`)
        .map((e) => JSON.stringify(e)),
    );
    const fresh = events.filter((e) => !there.has(JSON.stringify(e)));
    if (!fresh.length) return own;
    return methods.append(ctx, user, own.id, fresh, title, fresh.at(-1)?.at ?? now);
  },
  /** Adds a turn's events; an untitled session takes `title`. */
  append: (
    ctx,
    user: string,
    id: string,
    added: SessionEvent[],
    title: string,
    now: number,
  ): ChatSession => {
    const session = found(ctx, user, id);
    const events = [...eventsOf(ctx).get(`${user}/${id}`), ...added].slice(-KEEP);
    eventsOf(ctx).put(`${user}/${id}`, events);
    const next = { ...session, title: session.title || title, updated: now };
    save(ctx, user, next);
    ctx.emit(changed(ChatsChanged, { user, id }));
    return next;
  },
  /** What a turn changed was undone, or made again: its event says so. */
  turned: (ctx, user: string, id: string, mark: string, changes: RunChanges): boolean => {
    found(ctx, user, id);
    const events = eventsOf(ctx).get(`${user}/${id}`);
    if (!events.some((e) => e.changes?.mark === mark)) return false;
    eventsOf(ctx).put(
      `${user}/${id}`,
      events.map((e) => (e.changes?.mark === mark ? { ...e, changes } : e)),
    );
    ctx.emit(changed(ChatsChanged, { user, id }));
    return true;
  },
} satisfies ServerOf<ChatsApi, typeof state>; // the gateway's methods, each with its context (and `get`)

export const server = defineServer(methods, { state });
