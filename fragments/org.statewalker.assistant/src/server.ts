// The assistant fragment's server part, its package's `./server` entry, built and loaded apart
// from the runtime half: each member's Chat view transcript, kept in the fragment's instance (one
// per app runtime), so the view survives the runtime's sleep. The session itself is the
// harness's (system.agents). `user` is whose session ("": the runtime's own work); a member never
// reaches another's (#324). It announces each change of a transcript as `TranscriptChanged`, and
// the Chat views reload. It keeps too the calls that wait for a member's review
// (statewalker/statewalker-root#1241), and announces them as `WaitingChanged`.

import { changed, defineServer, type ServerContext, type ServerOf } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import {
  EventSchema,
  type KeptCall,
  MAX_WAITING,
  type SessionEvent,
  TranscriptChanged,
  type TranscriptsApi,
  type WaitingCallsApi,
  WaitingChanged,
} from "./api.js";

/** The events kept, the newest. */
const KEEP = 200;

const Events = s.array(EventSchema, { default: [] });

/** Its stored state: each member's transcript (`events/<user>`), and the runtime's own work's
 * (`own`; before typed state, the key `events`, which a family's name now holds). */
const Call = s.object({
  id: s.string(),
  thread: s.string(),
  command: s.string(),
  args: s.string(),
  within: s.array(s.array(s.string())),
  changes: s.optional(s.string()),
  at: s.number(),
  state: s.enum(["waiting", "failed", "done", "discarded"]),
  said: s.optional(s.string()),
});
const state = {
  events: s.map(Events),
  own: Events,
  // each member's calls that wait for their review (`calls/<user>/<id>`), and the last id's number
  calls: s.map(Call),
  next: s.integer({ default: 0 }),
};
type Ctx = ServerContext<typeof state>;

const read = ({ state }: Ctx, user: string): SessionEvent[] =>
  user ? state.map("events").get(user) : state.get("own");
const write = ({ state }: Ctx, user: string, events: SessionEvent[]) =>
  user ? state.map("events").put(user, events) : state.put("own", events);

/** A member's calls are under their name, whatever is in it. */
const callsOf = (user: string) => `${encodeURIComponent(user)}/`;
const mine = ({ state }: Ctx, user: string) =>
  state
    .map("calls")
    .list(callsOf(user))
    .map(([, call]) => call);
const isDecided = ({ state }: KeptCall) => state === "done" || state === "discarded";
/** Forgets those of the member's calls that `gone` says; whether there were any. */
const forget = (ctx: Ctx, user: string, gone: (call: KeptCall) => boolean) => {
  const all = mine(ctx, user).filter(gone);
  for (const { id } of all) ctx.state.map("calls").delete(callsOf(user) + id);
  return all.length > 0;
};

const methods = {
  events: (ctx, user: string): SessionEvent[] => read(ctx, user),
  append: (ctx, user: string, added: SessionEvent[]): SessionEvent[] => {
    const events = [...read(ctx, user), ...added].slice(-KEEP);
    write(ctx, user, events);
    ctx.emit(changed(TranscriptChanged, { user }));
    return events;
  },
  drop: (ctx, user: string, taken: SessionEvent[]): SessionEvent[] => {
    // by what they say, not by how many: a turn that ended meanwhile may have pushed the oldest out
    const gone = new Set(taken.map((e) => JSON.stringify(e)));
    const left = read(ctx, user).filter((e) => !gone.has(JSON.stringify(e)));
    write(ctx, user, left);
    ctx.emit(changed(TranscriptChanged, { user }));
    return left;
  },
  clear: (ctx, user: string): SessionEvent[] => {
    const { emit } = ctx;
    write(ctx, user, []);
    emit(changed(TranscriptChanged, { user }));
    return [];
  },
  keep: (ctx, user: string, call: Omit<KeptCall, "id" | "state" | "said">): boolean => {
    const there = mine(ctx, user);
    if (there.filter((c) => !isDecided(c)).length >= MAX_WAITING) return false;
    // outcomes nobody was told: their conversations did not go on
    const old = new Set(
      there
        .filter(isDecided)
        .slice(0, -MAX_WAITING)
        .map((c) => c.id),
    );
    if (old.size) forget(ctx, user, ({ id }) => old.has(id));
    const n = ctx.state.get("next") + 1;
    ctx.state.put("next", n);
    // listed by their keys: in the order they were made
    const id = `c${String(n).padStart(10, "0")}`;
    ctx.state.map("calls").put(callsOf(user) + id, { ...call, id, state: "waiting" });
    ctx.emit(changed(WaitingChanged, { user }));
    return true;
  },
  calls: (ctx, user: string, thread?: string): KeptCall[] =>
    mine(ctx, user).filter((c) => thread === undefined || c.thread === thread),
  take: (ctx, user: string, id: string): KeptCall | null => {
    const call = ctx.state.map("calls").get(callsOf(user) + id);
    if (!call || isDecided(call)) return null;
    // not announced: it is over in a moment, unless the runtime stops
    ctx.state.map("calls").put(callsOf(user) + id, { ...call, state: "failed", said: "" });
    return call;
  },
  settle: (
    ctx,
    user: string,
    id: string,
    became: Pick<KeptCall, "state" | "said" | "changes">,
  ): void => {
    const call = ctx.state.map("calls").get(callsOf(user) + id);
    if (!call) return; // its conversation was deleted meanwhile
    const { said: _, ...bare } = call;
    ctx.state.map("calls").put(callsOf(user) + id, { ...bare, ...became });
    ctx.emit(changed(WaitingChanged, { user }));
  },
  forget: (ctx, user: string, ids: string[]): void => {
    forget(ctx, user, (c) => isDecided(c) && ids.includes(c.id));
  },
  dropCalls: (ctx, user: string, thread: string): void => {
    if (forget(ctx, user, (c) => c.thread === thread)) ctx.emit(changed(WaitingChanged, { user }));
  },
} satisfies ServerOf<TranscriptsApi & WaitingCallsApi, typeof state>; // the gateway's methods, each with its context

export const server = defineServer(methods, { state });
