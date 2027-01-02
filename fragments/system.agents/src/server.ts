// The agents fragment's server half (statewalker/statewalker-root#940): the harness's REST API,
// reached from the fragment's instance, the one place that holds the harness's Durable Object
// namespaces (`ctx.objects`). Each call is one harness request, answered as its status and JSON
// body; the harness's fetch is the Worker's (objects.ts registers it in the realm). Where the host
// binds no class (plain Node) the instance says so. It also keeps each member's
// current session id, and sends the one-shot requests of the `Model` adapter (gateway.ts).

import { changed, defineServer, type ServerContext, type ServerOf } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import {
  type ModelStep,
  type ModelStepAnswer,
  type ModelUse,
  UsageChanged,
  type UsageLine,
} from "./api.js";
import { type ModelTarget, requestModel } from "./gateway.js";
import { ASK, registry } from "./host.js";
import {
  type AskedInTurn,
  add,
  begin,
  begun,
  follow,
  ledgerState,
  linesOf,
  refusal,
} from "./ledger.js";
import { HELD, harnessEnv } from "./vars.js";

/** One harness request: a path under /v1, a member's token, a JSON body. */
export interface HarnessCall {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  token: string;
  body?: unknown;
}

export type HarnessAnswer =
  | { status: number; body: unknown }
  | { status: 0; body: { error: "unavailable" } };

/** Its stored state: each member's current session (`session/<user>`) and each of their named
 * threads' (a chat's: `thread/<user>/<thread>`, both URI-encoded), and what the model used
 * (ledger.ts). */
const state = { session: s.map(s.string()), thread: s.map(s.string()), ...ledgerState };

/** Where a member's current session, or one of their named threads', is kept. */
type Ctx = ServerContext<typeof state>;

const sessionOf = ({ state }: Ctx, user: string, thread?: string) =>
  thread
    ? { map: state.map("thread"), sub: `${encodeURIComponent(user)}/${encodeURIComponent(thread)}` }
    : { map: state.map("session"), sub: user };

/** The server part as the runtime half reaches it (the `Agents` adapter, as the runtime): its
 * methods are checked against it (`ServerOf<HarnessApi>`). */
export interface HarnessApi {
  /** Whether this host runs the harness: its classes bound, its Worker module loaded. */
  available(): Promise<boolean>;
  harness(call: HarnessCall): Promise<HarnessAnswer>;
  /** The app runtime this instance is of. */
  runtime(): Promise<string>;
  /** The member's current session (or `thread`'s), if they have one. */
  session(user: string, thread?: string): Promise<string | undefined>;
  setSession(user: string, session: string | undefined, thread?: string): Promise<void>;
  /** The member's thread whose session it is, "" for their own; undefined: none of theirs now. */
  threadOf(user: string, session: string): Promise<string | undefined>;
  /** One request of the owner's model, their key given for it and not kept; refused once the month's
   * tokens reached `limit`. What it used is recorded as fragment `by`'s. */
  step(target: ModelTarget, step: ModelStep, by: string, limit?: number): Promise<ModelStepAnswer>;
  /** Why the model may not be asked now, under the owner's monthly `limit`. */
  refusal(limit?: number): Promise<string | undefined>;
  /** Begins to count what a turn uses. */
  begin(turn: string, asked: AskedInTurn): Promise<void>;
  /** Counts what the turn used since it was last read, `total` being all of it; why it may not go
   * on, under `limit`. */
  count(turn: string, total: ModelUse, ended: boolean, limit?: number): Promise<string | undefined>;
  /** The member's turns that are still counted. */
  begun(user: string, own?: string): Promise<string[]>;
  /** What the model used in `month`. */
  used(month: string): Promise<UsageLine[]>;
}

const methods = {
  /** Whether this host runs the harness: its classes bound, its Worker module loaded. */
  available: ({ objects }): boolean => !!objects && !!registry().harness,
  async harness({ objects, ask }, call: HarnessCall): Promise<HarnessAnswer> {
    const fetch = registry().harness;
    if (!objects || !fetch) return { status: 0, body: { error: "unavailable" } };
    const response = await fetch(
      new Request(`http://agents.local${call.path}`, {
        method: call.method,
        headers: {
          authorization: `Bearer ${call.token}`,
          ...(call.body === undefined ? {} : { "content-type": "application/json" }),
        },
        body: call.body === undefined ? undefined : JSON.stringify(call.body),
      }),
      // the harness's fetch asks the runtime through this instance (host.ts `remoteHost`)
      { ...harnessEnv(objects), [ASK]: ask },
    );
    const text = await response.text();
    let body: unknown = text;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      // not JSON: the text as it came
    }
    return { status: response.status, body };
  },
  /** The app runtime this instance is of. */
  runtime: ({ appRuntime }): string => appRuntime,
  /** The member's current session (or `thread`'s), if they have one. */
  session: (ctx, user: string, thread?: string): string | undefined => {
    const { map, sub } = sessionOf(ctx, user, thread);
    return map.get(sub);
  },
  setSession: (ctx, user: string, session: string | undefined, thread?: string): void => {
    const { map, sub } = sessionOf(ctx, user, thread);
    if (session) map.put(sub, session);
    else map.delete(sub);
  },
  threadOf: ({ state }, user: string, session: string): string | undefined => {
    if (state.map("session").get(user) === session) return "";
    const prefix = `${encodeURIComponent(user)}/`;
    for (const [sub, kept] of state.map("thread").list(prefix)) {
      const thread = decodeURIComponent(sub.slice(sub.indexOf("/") + 1));
      if (kept === session) return thread;
      // a conversation held to chosen files has its session in a workspace of its own (agents.ts)
      if (thread.startsWith(HELD) && (JSON.parse(kept) as { session?: string }).session === session)
        return thread.slice(HELD.length);
    }
    return undefined;
  },
  async step(ctx, target: ModelTarget, step: ModelStep, by: string, limit?: number) {
    const why = refusal(ctx, limit);
    if (why) throw new Error(why);
    const asked = { user: target.user, for: by, model: target.model };
    return requestModel(target, step, (use) => {
      if (add(ctx, asked, use)) ctx.emit(changed(UsageChanged, {}));
    });
  },
  refusal,
  begin,
  count(ctx, turn: string, total: ModelUse, ended: boolean, limit?: number) {
    if (follow(ctx, turn, total, ended)) ctx.emit(changed(UsageChanged, {}));
    return refusal(ctx, limit);
  },
  begun,
  used: linesOf,
} satisfies ServerOf<HarnessApi, typeof state>; // each method with its context

export const server = defineServer(methods, { state });

export type Settings = {
  provider: string;
  endpoint: string;
  model: string;
  "fast-model": string;
  "monthly-tokens": string;
};
