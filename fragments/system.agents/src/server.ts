// The agents fragment's server half (statewalker/statewalker-root#940): the harness's REST API,
// reached from the fragment's instance, the one place that holds the harness's Durable Object
// namespaces (`ctx.objects`). Each call is one harness request, answered as its status and JSON
// body; the harness's fetch is the Worker's (objects.ts registers it in the realm). Where the host
// binds no class (plain Node) the instance says so. It also keeps each member's
// current session id, and sends the one-shot requests of the `Model` adapter (gateway.ts).

import { defineServer, type ServerContext, type ServerOf } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import type { ModelStep, ModelStepAnswer } from "./api.js";
import { type ModelTarget, requestModel } from "./gateway.js";
import { ASK, registry } from "./host.js";
import { harnessEnv } from "./vars.js";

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
 * threads' (a chat's: `thread/<user>/<thread>`, both URI-encoded). */
const state = { session: s.map(s.string()), thread: s.map(s.string()) };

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
  /** One request of the owner's model, their key given for it and not kept. */
  step(target: ModelTarget, step: ModelStep): Promise<ModelStepAnswer>;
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
  /** One request of the owner's model, their key given for it and not kept. */
  step: (_, target: ModelTarget, step: ModelStep): Promise<ModelStepAnswer> =>
    requestModel(target, step),
} satisfies ServerOf<HarnessApi, typeof state>; // each method with its context

export const server = defineServer(methods, { state });

export type Settings = {
  provider: string;
  endpoint: string;
  model: string;
  "fast-model": string;
};
