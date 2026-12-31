// This page's application moved, running, from this tab to the server the page came from
// (@statewalker/core.host/moving): the tab's worker does the move, and the page signs its person in
// there, asks and shows. A page whose application runs on a server has nothing to move from here.

import {
  DEPARTURE_PATH,
  type Departure,
  type MoveAnswer,
  type TakeAnswer,
} from "@statewalker/core.host/moving";

import { failureOf } from "@statewalker/core.sdk";
import { personAt } from "./person.js";
import { HOST, RUNTIME, sendToHost, tokenFor } from "./platform.js";

export type { Departure, MoveAnswer };

/** The other place an application of this tab can run: the server of this page's address. */
export interface Elsewhere {
  /** Its address, as people read it. */
  host: string;
  /** Who this browser signs in as there; undefined: nobody yet. */
  name?: string;
}

const post = (path: string, body: object) =>
  fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
const there = personAt(post);
const owner = () => RUNTIME.split("/")[0] ?? "";

/** How the server signs people in; undefined when there is none (the page is files alone). */
async function serverAuth(): Promise<{ devLogin?: string; signIn?: string } | undefined> {
  const res = await fetch("/.well-known/host.json").catch(() => undefined);
  if (!res?.ok) return undefined;
  return (await res.json().catch(() => undefined))?.auth;
}

async function theirToken(): Promise<string> {
  const auth = await serverAuth();
  if (!auth?.devLogin) return (await there.signIn()).token;
  const res = await post("/auth/dev-login", { user: owner() });
  const reply = await res.json().catch(() => undefined);
  if (!reply?.token) throw failureOf(reply, res.status);
  return reply.token;
}

async function tab<T>(what: string, body: object = {}): Promise<T> {
  const res = await sendToHost(DEPARTURE_PATH + what, {
    method: "POST",
    body: JSON.stringify({ runtime: RUNTIME, ...body }),
  });
  const reply = await res.json();
  if (reply.error) throw failureOf(reply, res.status);
  return reply.value ?? undefined;
}
const request = async () => ({
  to: location.origin,
  token: await tokenFor(RUNTIME),
  theirToken: await theirToken(),
});

export const moving = {
  /** Whether this page's application runs in this tab. */
  here: HOST === "browser",
  /** The name its address is under: only that person can bring it to the server. */
  owner,
  /** The server it can go to, if there is one. */
  async elsewhere(): Promise<Elsewhere | undefined> {
    const auth = await serverAuth();
    if (!auth) return undefined;
    const name = auth.devLogin ? owner() : await there.name();
    return { host: location.host, ...(name ? { name } : {}) };
  },
  /** What the server says of it, before anything stops. */
  ask: async () => tab<TakeAnswer>("ask", await request()),
  /** Moves it; `without`: what the server does not have stays behind. */
  move: async (without: boolean) => tab<MoveAnswer>("move", { ...(await request()), without }),
  /** Where it went, when it left this tab. */
  state: () => tab<Departure | undefined>("state"),
  /** Finishes a move whose last step was not answered. */
  resume: async () => tab<Departure | undefined>("resume", { theirToken: await theirToken() }),
  /** Its page on the server. */
  link(): string {
    const page = new URL(location.pathname, location.href);
    for (const [k, v] of new URLSearchParams(location.search))
      if (k !== "host") page.searchParams.set(k, v);
    page.searchParams.set("runtime", RUNTIME);
    return page.href;
  },
};
