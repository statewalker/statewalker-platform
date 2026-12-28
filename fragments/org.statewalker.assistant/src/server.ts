// The assistant fragment's server part, its package's `./server` entry, built and loaded apart
// from the runtime half: each member's Chat view transcript, kept in the fragment's instance (one
// per app runtime), so the view survives the runtime's sleep. The session itself is the
// harness's (system.agents). `user` is whose session ("": the runtime's own work); a member never
// reaches another's (#324). It announces each change of a transcript as `TranscriptChanged`, and
// the Chat views reload.

import { changed, defineServer, type ServerContext, type ServerOf } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import { EventSchema, type SessionEvent, TranscriptChanged, type TranscriptsApi } from "./api.js";

/** The events kept, the newest. */
const KEEP = 200;

const Events = s.array(EventSchema, { default: [] });

/** Its stored state: each member's transcript (`events/<user>`), and the runtime's own work's
 * (`own`; before typed state, the key `events`, which a family's name now holds). */
const state = { events: s.map(Events), own: Events };
type Ctx = ServerContext<typeof state>;

const read = ({ state }: Ctx, user: string): SessionEvent[] =>
  user ? state.map("events").get(user) : state.get("own");
const write = ({ state }: Ctx, user: string, events: SessionEvent[]) =>
  user ? state.map("events").put(user, events) : state.put("own", events);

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
} satisfies ServerOf<TranscriptsApi, typeof state>; // the gateway's methods, each with its context

export const server = defineServer(methods, { state });
