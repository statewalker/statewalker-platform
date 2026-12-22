// PROTOTYPE: how the page reaches its app runtime, per host (no UI here, page.tsx draws):
//   ?host=server   the JSON API by fetch, the view hub by WebSocket (/ws/runtime/<name>), and the
//                  storages this page holds served by another (/ws/storage/<name>), all on the
//                  server that serves this page
//   ?host=browser  the platform runs in this tab: CellB in a Dedicated Worker (cellb-host.ts)
//                  answers the API and relays the runtime's WebSocket to a MessagePort
//
// The runtime's edge (@statewalker/core.host/edge): POST /api/runtime/<method> { name, args } -> { value } |
// { error: { code, message, data? } } (thrown as a `CommandFailure`); a resource's bytes by GET and PUT /api/runtime/content; with `?debug=1` (the
// scenario's run in a tab), the debug routes too. Every call carries a session token of the
// runtime's user ("<user>/<name>"), from the development issuer (POST /auth/dev-login, Q1): a
// header on requests, `?token=` on the WebSocket's URL.

import {
  apiPath,
  connectionPath,
  contentPath,
  type Kind,
  type Port,
  socketPort,
} from "@statewalker/core.host/page";
import { type CommandToken, failureOf } from "@statewalker/core.sdk";
import { narrower } from "./narrow.js";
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
const send: Send = (path, init) =>
  worker()?.send(path, init) ??
  fetch(path, { method: init.method, body: init.body as BodyInit, headers: init.headers });

const tokens = new Map<string, Promise<string>>();

/** A session token of the user runtime `name` belongs to ("<user>/<name>"), signed in once. */
function tokenFor(name: string): Promise<string> {
  const user = name.split("/")[0] ?? "";
  let token = tokens.get(user);
  if (!token) {
    token = send("/auth/dev-login", { method: "POST", body: JSON.stringify({ user }) }).then(
      async (res) => {
        const reply = await res.json();
        if (!reply.token) throw failureOf(reply, res.status);
        return reply.token as string;
      },
    );
    tokens.set(user, token);
    token.catch(() => tokens.delete(user));
  }
  return token;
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

/** Whether the server refuses `token` itself (it expired, or the server has new keys). A failed
 * WebSocket does not tell that from a server that is away, and a good token must be kept: while
 * the server still holds this page's lost connection, it takes the page back only under the same
 * token (core.host's `callerOf`). */
async function refused(name: string, token: string): Promise<boolean> {
  try {
    const res = await send(apiPath("runtime", "describe", name), {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ name, args: [] }),
    });
    return res.status === 401;
  } catch {
    return false; // away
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
    if (await refused(name, token)) tokens.delete(name.split("/")[0] ?? "");
    throw new Error(`no connection to ${name}`);
  }
  ws.onclose = () => onClose?.();
  return socketPort(ws);
}
