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
  type Kind,
  type Port,
  socketPort,
} from "@statewalker/core.host/page";
import { type CommandToken, failureOf } from "@statewalker/core.sdk";
import { inviteLink } from "@statewalker/core.sdk/access/sign-in";
import { narrower } from "./narrow.js";
import { personAt, type SignedIn } from "./person.js";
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
  RUNTIME ||= defaults.runtime;
  APPLICATION ||= defaults.application;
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
  let next = 0;
  const ready = new Promise<void>((resolve, reject) => {
    worker.addEventListener("message", ({ data }) => {
      if (data.ready) resolve();
      if (data.failed) reject(new Error(data.failed));
      if (data.id !== undefined)
        pending.get(data.id)?.(
          new Response(data.body, {
            status: data.status,
            headers: data.headers ?? (data.type ? { "content-type": data.type } : {}),
          }),
        );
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
  /** A connection to a runtime's view hub, relayed by the worker. */
  const connect = async (
    name: string,
    kind: ConnectionKind,
    token: string,
  ): Promise<MessagePort> => {
    await ready;
    const { port1, port2 } = new MessageChannel();
    worker.postMessage({ connect: name, kind, token }, [port2]);
    return port1;
  };
  return { send, connect };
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
let asked: Promise<{ devLogin?: string; signIn?: string; invite?: string }> | undefined;
function hostAuth() {
  asked ??= send("/.well-known/host.json", { method: "GET" }).then(
    async (res) => (await res.json()).auth ?? {},
  );
  asked.catch(() => {
    asked = undefined; // away: asked again
  });
  return asked;
}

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

const tokens = new Map<string, Promise<string>>();
/** Whose token a call to runtime `name` carries: the person's own, whoever owns the runtime; on
 * a host that needs no login, its owner's. */
const PERSON = "";
const holder = async (name: string) =>
  (await needsNoLogin()) ? (name.split("/")[0] ?? "") : PERSON;

/** The session token for a call to runtime `name`, signed in once. */
async function tokenFor(name: string): Promise<string> {
  const user = await holder(name);
  let token = tokens.get(user);
  if (!token) {
    token =
      user === PERSON
        ? person.signIn().then((signed) => signed.token)
        : send(HOST === "browser" ? "/auth/local" : "/auth/dev-login", {
            method: "POST",
            body: JSON.stringify({ user }),
          }).then(async (res) => {
            const reply = await res.json();
            if (!reply.token) throw failureOf(reply, res.status);
            return reply.token as string;
          });
    tokens.set(user, token);
    token.catch(() => tokens.delete(user));
  }
  return token;
}

let signedName = "";
/** Whether the person of this page owns its runtime. On a host that needs no login every call is
 * the owner's. */
export const ownsRuntime = async (): Promise<boolean> =>
  (await needsNoLogin()) || (!!signedName && RUNTIME.split("/")[0] === signedName);

/** The page runs as `signed` from now on: its own runtime is theirs, unless the address names
 * another. */
export function signedInAs({ name, token, runtime }: SignedIn): void {
  signedName = name;
  tokens.set(PERSON, Promise.resolve(token));
  if (runtime) RUNTIME = runtime;
  else if (!params.get("runtime")) RUNTIME = `${name}/${RUNTIME.split("/").slice(1).join("/")}`;
}

const auth = async (name: string) => ({ authorization: `Bearer ${await tokenFor(name)}` });

/** A method of a Durable Object, with the request's headers (its token). */
async function callWith(
  headers: Record<string, string>,
  kind: Kind,
  name: string,
  method: string,
  args: unknown[],
) {
  const res = await send(apiPath(kind, method, name), {
    method: "POST",
    headers,
    body: JSON.stringify({ name, args }),
  });
  const reply = await res.json();
  if (reply.error) throw failureOf(reply, res.status, method === "run" ? String(args[0]) : method);
  return reply.value ?? undefined;
}

/** A method of a Durable Object: the runtime's public ones, or, on a debug edge, any listed. */
export async function call(kind: Kind, name: string, method: string, ...args: unknown[]) {
  return callWith(await auth(name), kind, name, method, args);
}

/** Resources' bytes of this page's runtime, by URI: what client halves read and upload. */
export const content = {
  async read(uri: string): Promise<Uint8Array | undefined> {
    const res = await send(contentPath(RUNTIME, uri), {
      method: "GET",
      headers: await auth(RUNTIME),
    });
    if (res.status === 404) return undefined;
    if (!res.ok) throw failureOf(await res.json().catch(() => undefined), res.status);
    return new Uint8Array(await res.arrayBuffer());
  },
  async write(uri: string, bytes: Uint8Array): Promise<void> {
    const res = await send(contentPath(RUNTIME, uri), {
      method: "PUT",
      body: bytes,
      headers: await auth(RUNTIME),
    });
    if (!res.ok) throw failureOf(await res.json().catch(() => undefined), res.status);
  },
};

/** A method of this page's app runtime. */
export const rt = (method: string, ...args: unknown[]) => call("runtime", RUNTIME, method, ...args);

/** A link to this page's runtime under the page's token narrowed by a Biscuit block
 * (core.sdk/client `ClientContext.narrow`): a sandbox's broker runs its grant with it. */
export const narrow = narrower({
  token: () => tokenFor(RUNTIME),
  call: (token, method, ...args) =>
    callWith({ authorization: `Bearer ${token}` }, "runtime", RUNTIME, method, args),
});

/** A command by its token: the arguments are checked against the command's type. */
export const run = <A, R>(command: CommandToken<A, R>, args: A) =>
  rt("run", command.id, args) as Promise<R>;

/** "runtime": the view hub; "events": what the runtime reports to an attached client (#739);
 * "storage": this page serves the storages it holds to the runtime. */
type ConnectionKind = "runtime" | "events" | "storage";

/** The status with which the server refuses `token`: 401, itself (it expired, or the server has new
 * keys); 403, its person here (they left, or were removed). Undefined when it does not: a failed
 * WebSocket does not tell that from a server that is away, and a good token must be kept: while
 * the server still holds this page's lost connection, it takes the page back only under the same
 * token (core.host's `callerOf`). */
async function refusal(name: string, token: string): Promise<401 | 403 | undefined> {
  try {
    const res = await send(apiPath("runtime", "describe", name), {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ name, args: [] }),
    });
    return res.status === 401 || res.status === 403 ? res.status : undefined;
  } catch {
    return undefined; // away
  }
}

/** A connection to runtime `name`'s view hub (or its storage connection). `onClose` hears a
 * WebSocket close (the runtime slept, the server restarted): the caller connects again. */
export async function connect(
  name: string,
  onClose?: () => void,
  kind: ConnectionKind = "runtime",
): Promise<Port> {
  const token = await tokenFor(name);
  const tab = worker();
  if (tab) return tab.connect(name, kind, token);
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
    if (status === 401) tokens.delete(await holder(name));
    throw Object.assign(new Error(`no connection to ${name}`), status === 403 ? { status } : {});
  }
  ws.onclose = () => onClose?.();
  return socketPort(ws);
}
