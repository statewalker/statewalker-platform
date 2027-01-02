// PROTOTYPE: how the page reaches its app runtime, per host (no UI here, page.tsx draws):
//   ?host=server   the JSON API by fetch, the view hub by WebSocket (/ws/runtime/<name>), and the
//                  storages this page holds served by another (/ws/storage/<name>), all on the
//                  server that serves this page
//   ?host=browser  the platform runs in this tab: CellB in a Dedicated Worker (cellb-host.ts)
//                  answers the API and relays the runtime's WebSocket to a MessagePort
//
// The runtime's edge (@statewalker/core.host/edge): POST /api/runtime/<method> { name, args } -> { value } |
// { error: { code, message, data? } } (thrown as a `CommandFailure`); a resource's bytes by GET and PUT /api/runtime/content; with `?debug=1` (the
// scenario's run in a tab), the debug routes too. Every call carries a session token: a header on
// requests, `?token=` on the WebSocket's URL. It is the token of the person signed in to the host
// with this browser's key (person.ts). Nobody signs in to a platform in this tab, which is this
// page's alone, nor to a development host: a call carries a token of the runtime's user
// ("<user>/<name>"), from the tab's worker (POST /auth/local) or the host's development issuer
// (POST /auth/dev-login, Q1).

import {
  apiPath,
  connectionPath,
  contentPath,
  fragmentPath,
  type Kind,
  type Port,
  socketPort,
} from "@statewalker/core.host/page";
import { type CommandToken, failureOf } from "@statewalker/core.sdk";
import { inviteLink } from "@statewalker/core.sdk/access/sign-in";
import { SESSION_TTL } from "@statewalker/core.sdk/access/tokens";
import type { ClientContext } from "@statewalker/core.sdk/client";
import type { Closed } from "./link.js";
import { narrower } from "./narrow.js";
import { personAt, type SignedIn } from "./person.js";
import { responseOf } from "./worker-answer.js";
import { workerUrl } from "./worker-url.js";

const params = new URLSearchParams(location.search);
export const HOST = params.get("host") ?? "server";
/** The page's app runtime, `?runtime=`, else the application's default (`configurePage`). */
export let RUNTIME = params.get("runtime") ?? "";
/** The application a new runtime is created from, `?app=`, else the page's default. */
export let APPLICATION = params.get("app") ?? "";
export const BOOT = params.get("boot") !== "none";
/** Where the page's build is: its scripts, CellB's worker, the fragments' client halves. */
export let BASE = new URL(".", location.href);

/** The page's defaults, from its entry (an application's web/main.tsx): the build's URL and, unless
 * the address names them, the runtime and the application. Called before anything is sent. */
export function configurePage(defaults: { base: URL; runtime: string; application: string }) {
  BASE = defaults.base;
  home = defaults.runtime.split("/")[0] ?? "";
  RUNTIME ||= defaults.runtime;
  APPLICATION ||= defaults.application;
}

let home = "";
/** Who owns the application that the page opens by default, where nobody signs in. */
export const homeOwner = (): string => home;

/** The page opens `runtime` (applications.ts). Called before anything is asked of one. */
export function openOn(runtime: string): void {
  RUNTIME = runtime;
}

/** Who owns what is made in this tab; "": whoever owns the page's default (a development host's, or a
 * browser that keeps nothing). */
let ownOwner = "";
/** In a tab, who this browser is (person.ts `own`): only what is under that name can move to a server
 * later. Called before the page chooses its application. */
export async function nameThisBrowser(isForDevelopment: () => Promise<boolean>): Promise<void> {
  if (HOST !== "browser" || params.get("debug") === "1") return;
  const signed = await person.name().catch(() => undefined);
  if (!signed && (await isForDevelopment())) return;
  ownOwner = await person.own().catch(() => "");
}
/** The owner of a new application of this page's person. */
export const newOwner = (): string => ownOwner || (RUNTIME.split("/")[0] ?? "");

/** In a tab, an application this browser has none of yet starts under the browser's name, the one
 * its person has on the server of this address if they have: only so can it move there (moving.ts). `moved`: whether the one at the
 * page's own address left this browser, or is leaving: it is this page's still. */
export async function nameOwnRuntime(moved: () => Promise<boolean>): Promise<void> {
  if (HOST !== "browser" || params.get("runtime")) return;
  const name = ownOwner;
  if (!name || RUNTIME.startsWith(`${name}/`) || (await moved())) return;
  const there = await rt("describe").then(
    () => true,
    () => false,
  );
  if (!there) RUNTIME = `${name}/${RUNTIME.split("/").slice(1).join("/")}`;
}

/** A request to the edge: the server's by fetch, or the tab's CellB by a message. */
type Send = (
  path: string,
  init: { method: string; body?: string | Uint8Array; headers?: Record<string, string> },
) => Promise<Response>;

function workerTransport() {
  const url = workerUrl(BASE, params);
  const worker = new Worker(url, { type: "module" });
  const pending = new Map<number, (response: Response) => void>();
  /** What each connection's end calls, by the id it was asked with. */
  const closing = new Map<number, () => void>();
  let next = 0;
  const ready = new Promise<void>((resolve, reject) => {
    worker.addEventListener("message", ({ data }) => {
      if (data.ready) resolve();
      if (data.failed) reject(new Error(data.failed));
      if (data.closed !== undefined) {
        closing.get(data.closed)?.();
        closing.delete(data.closed);
      }
      if (data.id !== undefined) pending.get(data.id)?.(responseOf(data));
    });
  });
  const send: Send = async (path, { method, body, headers }) => {
    await ready;
    const id = next++;
    return new Promise((resolve) => {
      pending.set(id, resolve);
      worker.postMessage({ id, path, method, body, headers });
    });
  };
  /** A connection to a runtime's view hub, relayed by the worker; `onClose` hears its end, as a
   * WebSocket's (the runtime started again on other code). */
  const connect = async (
    name: string,
    kind: ConnectionKind,
    token: string,
    onClose?: () => void,
  ): Promise<MessagePort> => {
    await ready;
    const { port1, port2 } = new MessageChannel();
    const id = next++;
    if (onClose) closing.set(id, onClose);
    worker.postMessage({ id, connect: name, kind, token }, [port2]);
    return port1;
  };
  return { send, connect, close: () => worker.terminate() };
}

// the tab's CellB, started on first use (after `configurePage` named the build's URL)
let started: ReturnType<typeof workerTransport> | undefined;
const worker = () => {
  if (HOST !== "browser") return undefined;
  if (!started) started = workerTransport();
  return started;
};
/** The page goes: what it tells last reaches the host only if the browser is asked to finish it. */
let leaving = false;
if (typeof addEventListener === "function") {
  addEventListener("pagehide", () => {
    leaving = true;
  });
  addEventListener("pageshow", () => {
    leaving = false;
  });
}
const send: Send = (path, init) =>
  worker()?.send(path, init) ??
  fetch(path, {
    method: init.method,
    body: init.body as BodyInit,
    headers: init.headers,
    ...(leaving ? { keepalive: true } : {}),
  });

/** A request to the host of this page's runtime, as it is: the tab's worker, or the server. */
export const sendToHost: Send = (path, init) => send(path, init);

/** Runs `work` with a platform in this tab beside the page's server, for an application this
 * browser takes from it (moving.ts). It ends with the work: one tab at a time holds its storage. */
export async function withTab<T>(work: (send: Send) => Promise<T>): Promise<T> {
  const tab = workerTransport();
  try {
    return await work(tab.send);
  } finally {
    tab.close();
  }
}

/** The person of this browser, on a host where people sign in with their key. */
export const person = personAt((path, body) =>
  send(path, { method: "POST", body: JSON.stringify(body) }),
);

/** Whether this page needs nobody to sign in: its platform is in this tab, or the host signs
 * people in by name, for development. */
export async function needsNoLogin(): Promise<boolean> {
  if (HOST === "browser") return true;
  const auth = await hostAuth();
  return !!auth.devLogin || !auth.signIn;
}

/** How people sign in to this page's host, as it says (asked once). */
let asked:
  | Promise<{ devLogin?: string; signIn?: string; invite?: string; setup?: string; enter?: string }>
  | undefined;
function hostAuth() {
  asked ??= send("/.well-known/host.json", { method: "GET" }).then(
    async (res) => (await res.json()).auth ?? {},
  );
  asked.catch(() => {
    asked = undefined; // away: asked again
  });
  return asked;
}

/** Whether nobody has come to this page's host yet: whoever does first keeps it. */
export const isNewHost = async (): Promise<boolean> =>
  !(await needsNoLogin()) && !!(await hostAuth()).setup;

/** Whether whoever opens this page may start, without an invite. */
export const isOpenHost = async (): Promise<boolean> =>
  !(await needsNoLogin()) && !!(await hostAuth()).enter;

/** The link of an invite to this page's host: this page, without the runtime it is on. */
export const hostInviteLink = (name: string, invite: string): string =>
  inviteLink(new URL(location.pathname, location.href), name, invite);

/** Whether an owner may bring people in to this page's host. */
export const mayInvite = async (): Promise<boolean> =>
  !(await needsNoLogin()) && !!(await hostAuth()).invite;

/** An invite to this page's runtime for `name`: its link, which only this page ever holds. */
export async function makeInvite(asks: {
  name: string;
  role: "owner" | "editor" | "viewer";
  days: number;
}): Promise<{ id: string; name: string; expires: number; link: string }> {
  const res = await send("/auth/invite", {
    method: "POST",
    headers: await auth(RUNTIME),
    body: JSON.stringify({ runtime: RUNTIME, ...asks }),
  });
  const reply = await res.json().catch(() => undefined);
  if (!res.ok) throw failureOf(reply, res.status);
  const { id, name, expires, invite } = reply;
  // the page it opens: this one, on this runtime
  const page = new URL(location.pathname, location.href);
  page.searchParams.set("runtime", RUNTIME);
  return { id, name, expires, link: inviteLink(page, name, invite) };
}

/** A session this page holds: its token, and when it asked for it. */
interface Session {
  token: Promise<string>;
  since: number;
  /** The session that takes its place, while it is asked for. */
  next?: Promise<string>;
}
const sessions = new Map<string, Session>();
/** Whose token a call to runtime `name` carries: the person's own, whoever owns the runtime; on
 * a host that needs no login, its owner's. */
const PERSON = "";
const holder = async (name: string) =>
  (await needsNoLogin()) ? (name.split("/")[0] ?? "") : PERSON;

/** Signs in as `user`: a new session token. */
async function signIn(user: string): Promise<string> {
  if (user === PERSON) {
    const signed = await person.signIn();
    if (signedName && signed.name !== signedName) {
      // another tab took another name in this browser: this page starts again as them, rather than
      // go on under their token with what it shows of the one before
      location.reload();
      throw new Error("Another person signed in in this browser");
    }
    return signed.token;
  }
  const res = await send(HOST === "browser" ? "/auth/local" : "/auth/dev-login", {
    method: "POST",
    body: JSON.stringify({ user }),
  });
  const reply = await res.json();
  if (!reply.token) throw failureOf(reply, res.status);
  return reply.token as string;
}

/** The session token for a call to runtime `name`, signed in once. */
export async function tokenFor(name: string): Promise<string> {
  const user = await holder(name);
  let session = sessions.get(user);
  if (!session) {
    session = { token: signIn(user), since: Date.now() };
    sessions.set(user, session);
    session.token.catch(() => sessions.delete(user));
    keepSessions();
  }
  return session.token;
}

/** A token is asked for again this long after the last: what it was given to (a command that runs,
 * a connection not moved yet) still holds it a while. */
const RENEW_MS = (SESSION_TTL * 5) / 6;
const RENEW_CHECK_MS = 60_000;
/** A token refused this young was not refused for its age: another would be too. */
const YOUNG_MS = 30_000;
/** How long a connection waits for the runs on it before it moves to the new session. */
const MOVE_WAIT_MS = SESSION_TTL / 12;

/** Another session in place of the one whose token is `old`; the page's view hub connection moves
 * to it. The one that took its place already, if one did. */
async function renewed(user: string, old: string): Promise<string> {
  const session = sessions.get(user);
  if (!session) throw new Error("This page has no session");
  if ((await session.token) !== old) return session.token;
  session.next ??= (async () => {
    const since = Date.now();
    const token = await signIn(user);
    sessions.set(user, { token: Promise.resolve(token), since });
    return token;
  })();
  try {
    return await session.next;
  } catch (e) {
    session.next = undefined; // away, or refused: the old one stays
    throw e;
  }
}

/** Whether the host refuses to sign the person in (their name, or this device, was removed), rather
 * than being away. */
const signInRefused = (e: unknown) => [401, 403].includes((e as { status?: number }).status ?? 0);

/** Asks for another session before each one's time is over (statewalker-platform#599): the calls
 * would be refused then, and the actions of its views, which the runtime runs under their
 * connection's token. A platform in this tab gives its page a token for the tab's life. */
async function renewOld(): Promise<void> {
  for (const [user, { token, since }] of [...sessions])
    if (Date.now() - since >= RENEW_MS)
      await token
        .then((old) => renewed(user, old))
        .then((fresh) => move(user, fresh, Date.now() - since >= SESSION_TTL))
        .catch((e) => {
          // tried again at the next check
          if (signInRefused(e) && Date.now() - since >= SESSION_TTL) drop(user);
        });
}
let keeping = false;
function keepSessions(): void {
  if (keeping || HOST === "browser") return;
  keeping = true;
  setInterval(() => void renewOld(), RENEW_CHECK_MS);
  // timers stand still while the computer sleeps, or the page is frozen
  if (typeof addEventListener === "function") {
    for (const back of ["focus", "online", "pageshow"])
      addEventListener(back, () => void renewOld());
  }
}

/** The open connections that must carry the page's session: the view hub's. The runtime keeps the
 * others through a token's expiry. */
const held = new Map<WebSocket, { user: string; token: string; moved?: true }>();
/** What runs on the view hub's connection now: moving it would lose the answers. */
const runs = new Set<Promise<unknown>>();

/** Tells of a run on the view hub's connection, which stays until it is answered. */
export function running<T>(run: Promise<T>): Promise<T> {
  const settled = run.then(
    () => undefined,
    () => undefined,
  );
  runs.add(settled);
  void settled.then(() => runs.delete(settled));
  return run;
}

/** Closes the connections of `user` under another token than `token`, so that they open again
 * under it: the runtime refuses the actions of a page connected under two. `now`: the old token is
 * refused already; else what runs on them is waited for, a while. */
async function move(user: string, token: string, now = false): Promise<void> {
  if (!now && runs.size) {
    let over = false;
    const wait = new Promise<void>((resolve) =>
      setTimeout(() => {
        over = true;
        resolve();
      }, MOVE_WAIT_MS),
    );
    // those that start while it waits too
    while (runs.size && !over) await Promise.race([Promise.all(runs), wait]);
    // another session came meanwhile, and moved them
    if ((await sessions.get(user)?.token) !== token) return;
  }
  for (const [ws, on] of held)
    if (on.user === user && on.token !== token && !on.moved) {
      on.moved = true;
      ws.close();
    }
}

/** Closes the connections of `user`, whose session is over and who gets no other: each is opened
 * again, refused, and the page tells them that they have no access. */
function drop(user: string): void {
  for (const [ws, on] of held) if (on.user === user) ws.close();
}

let signedName = "";
/** Every name that is the person's: theirs, and those of the visitors who signed in as them. */
let names: readonly string[] = [];
let visiting = false;
/** Whether the person came by themselves, and nobody knows them yet. */
export const isVisitor = (): boolean => visiting;
/** Whether the person of this page owns its runtime. On a host that needs no login every call is
 * the owner's. */
export const ownsRuntime = async (): Promise<boolean> =>
  (await needsNoLogin()) || names.includes(RUNTIME.split("/")[0] ?? "");

/** The page runs as `signed` from now on: its own runtime is theirs, unless the address names
 * another. */
export function signedInAs({ name, token, runtime, also = [], visitor = false }: SignedIn): void {
  signedName = name;
  names = [name, ...also];
  visiting = visitor;
  sessions.set(PERSON, { token: Promise.resolve(token), since: Date.now() });
  keepSessions();
  if (runtime) RUNTIME = runtime;
  else if (!params.get("runtime")) RUNTIME = `${name}/${RUNTIME.split("/").slice(1).join("/")}`;
}

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const auth = async (name: string) => bearer(await tokenFor(name));

/** A request about runtime `name` under this page's session, sent again under another one when the
 * server refuses the token: it expired (the computer slept), or the server has new keys. */
export async function sendSigned(
  name: string,
  path: string,
  init: Parameters<Send>[1],
): Promise<Response> {
  const user = await holder(name);
  const token = await tokenFor(name);
  const as = (its: string) => send(path, { ...init, headers: { ...init.headers, ...bearer(its) } });
  const res = await as(token);
  if (res.status !== 401) return res;
  const session = sessions.get(user);
  if (session && Date.now() - session.since < YOUNG_MS && (await session.token) === token)
    return res;
  const fresh = await renewed(user, token).catch((e) => {
    if (signInRefused(e)) drop(user);
  });
  if (!fresh) return res;
  void move(user, fresh, true);
  return as(fresh);
}

/** A method of a Durable Object, by a request sent with a token (`by`). */
async function callWith(
  by: (path: string, init: Parameters<Send>[1]) => Promise<Response>,
  kind: Kind,
  name: string,
  method: string,
  args: unknown[],
) {
  const res = await by(apiPath(kind, method, name), {
    method: "POST",
    body: JSON.stringify({ name, args }),
  });
  const reply = await res.json();
  if (reply.error) throw failureOf(reply, res.status, method === "run" ? String(args[0]) : method);
  return reply.value ?? undefined;
}

/** A method of a Durable Object: the runtime's public ones, or, on a debug edge, any listed. */
export async function call(kind: Kind, name: string, method: string, ...args: unknown[]) {
  return callWith((path, init) => sendSigned(name, path, init), kind, name, method, args);
}

/** Resources' bytes of this page's runtime, by URI: what client halves read and upload. */
export const content = {
  async read(uri: string): Promise<Uint8Array | undefined> {
    const res = await sendSigned(RUNTIME, contentPath(RUNTIME, uri), { method: "GET" });
    if (res.status === 404) return undefined;
    if (!res.ok) throw failureOf(await res.json().catch(() => undefined), res.status);
    return new Uint8Array(await res.arrayBuffer());
  },
  async range(
    uri: string,
    start: number,
    length: number,
  ): Promise<{ bytes: Uint8Array; size: number } | undefined> {
    const res = await sendSigned(RUNTIME, contentPath(RUNTIME, uri), {
      method: "GET",
      headers: { range: `bytes=${start}-${start + length - 1}` },
    });
    if (res.status === 404) return undefined;
    const size = Number(/\/(\d+)$/.exec(res.headers.get("content-range") ?? "")?.[1]);
    if (res.status === 416) return { bytes: new Uint8Array(), size };
    if (!res.ok) throw failureOf(await res.json().catch(() => undefined), res.status);
    const bytes = new Uint8Array(await res.arrayBuffer());
    // a server of an older version answers with the whole
    if (res.status === 200)
      return { bytes: bytes.subarray(start, start + length), size: bytes.length };
    return { bytes, size };
  },
  async write(uri: string, bytes: Uint8Array): Promise<void> {
    const res = await sendSigned(RUNTIME, contentPath(RUNTIME, uri), {
      method: "PUT",
      body: bytes,
    });
    if (!res.ok) throw failureOf(await res.json().catch(() => undefined), res.status);
  },
};

/** A request to the HTTP routes of a fragment of this page's runtime (`ClientContext.request`). */
export const request: NonNullable<ClientContext["request"]> = (fragment, path, init = {}) =>
  sendSigned(RUNTIME, fragmentPath(RUNTIME, fragment, path), { method: "GET", ...init });

/** A method of this page's app runtime. */
export const rt = (method: string, ...args: unknown[]) => call("runtime", RUNTIME, method, ...args);

/** A link to this page's runtime under the page's token narrowed by a Biscuit block
 * (core.sdk/client `ClientContext.narrow`): a sandbox's broker runs its grant with it. */
export const narrow = narrower({
  token: () => tokenFor(RUNTIME),
  call: (token, method, ...args) =>
    callWith(
      (path, init) => send(path, { ...init, headers: bearer(token) }),
      "runtime",
      RUNTIME,
      method,
      args,
    ),
});

/** A command by its token: the arguments are checked against the command's type. */
export const run = <A, R>(command: CommandToken<A, R>, args: A) =>
  rt("run", command.id, args) as Promise<R>;

/** "runtime": the view hub; "events": what the runtime reports to an attached client (#739);
 * "storage": this page serves the storages it holds to the runtime. */
type ConnectionKind = "runtime" | "events" | "storage";

/** The status with which the server refuses `token`: 401, itself (it expired, or the server has new
 * keys); 403, its person here (they left, or were removed); 404, there is none any more (its owner deleted it). Undefined when it does not: a failed
 * WebSocket does not tell that from a server that is away, and a good token must be kept: while
 * the server still holds this page's lost connection, it takes the page back only under the same
 * token (core.host's `callerOf`). */
async function refusal(name: string, token: string): Promise<401 | 403 | 404 | undefined> {
  try {
    const res = await send(apiPath("runtime", "describe", name), {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ name, args: [] }),
    });
    // a 404 of the host itself, not of a web server in front of it
    if (res.status === 404) return (await res.json()).error ? 404 : undefined;
    return res.status === 401 || res.status === 403 ? res.status : undefined;
  } catch {
    return undefined; // away
  }
}

/** A connection to runtime `name`'s view hub (or its storage connection). `onClose` hears a
 * WebSocket close (the runtime slept or started again, the server restarted; or `moved`: this page
 * has a new session): the caller connects again. */
export async function connect(
  name: string,
  onClose?: Closed,
  kind: ConnectionKind = "runtime",
): Promise<Port> {
  const user = await holder(name);
  const token = await tokenFor(name);
  const tab = worker();
  if (tab) return tab.connect(name, kind, token, onClose && (() => onClose()));
  const url = new URL(connectionPath(kind, name), location.href);
  url.searchParams.set("token", token);
  url.protocol = url.protocol.replace("http", "ws");
  const ws = new WebSocket(url);
  const opened = await new Promise<boolean>((resolve) => {
    ws.onopen = () => resolve(true);
    ws.onerror = () => resolve(false);
  });
  if (!opened) {
    const status = await refusal(name, token);
    let ended = status === 403 || status === 404;
    if (status === 401)
      await renewed(user, token).then(
        (fresh) => move(user, fresh, true),
        (e) => {
          ended = signInRefused(e);
        },
      );
    throw Object.assign(new Error(`no connection to ${name}`), ended ? { status: 403 } : {});
  }
  if (kind === "runtime") held.set(ws, { user, token });
  ws.onclose = () => {
    const moved = held.get(ws)?.moved;
    held.delete(ws);
    onClose?.(moved);
  };
  // the page took a new session while this opened
  void sessions.get(user)?.token.then((now) => move(user, now, true));
  return socketPort(ws);
}
