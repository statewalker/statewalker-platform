// PROTOTYPE: how the page reaches its app runtime, per host (no UI here, web/app.tsx draws):
//   ?host=server   the JSON API by fetch, the view hub by WebSocket (/ws/runtime/<name>), and the
//                  storages this page holds served by another (/ws/storage/<name>), all on the
//                  server that serves this page
//   ?host=browser  the platform runs in this tab: CellB in a Dedicated Worker (cellb-host.ts)
//                  answers the API and relays the runtime's WebSocket to a MessagePort
//
// JSON API: POST /api/<runtime|fragment|profile>/<method> { name, args } -> { value } | { error }

import type { CommandToken } from "../src/model/tokens.ts";
import { type Port, socketPort } from "../src/views/runtime-views.ts";

const params = new URLSearchParams(location.search);
export const HOST = params.get("host") ?? "server";
export const RUNTIME = params.get("runtime") ?? "alice/files";
/** The application a new runtime is created from (apps/files.ts, apps/notes.ts). */
export const APPLICATION = params.get("app") ?? "org.example.files-app";
export const BOOT = params.get("boot") !== "none";

type Send = (path: string, body: string) => Promise<string>;

function workerTransport() {
  const worker = new Worker(
    new URL("./cellb-host.js", import.meta.url) /* this module runs as build/app.js */,
    { type: "module" },
  );
  const pending = new Map<number, (body: string) => void>();
  let next = 0;
  const ready = new Promise<void>((resolve, reject) => {
    worker.addEventListener("message", ({ data }) => {
      if (data.ready) resolve();
      if (data.failed) reject(new Error(data.failed));
      if (data.id !== undefined) pending.get(data.id)?.(data.body);
    });
  });
  const send: Send = async (path, body) => {
    await ready;
    const id = next++;
    return new Promise((resolve) => {
      pending.set(id, resolve);
      worker.postMessage({ id, path, body });
    });
  };
  /** A connection to a runtime's view hub, relayed by the worker. */
  const connect = async (name: string, kind: ConnectionKind): Promise<MessagePort> => {
    await ready;
    const { port1, port2 } = new MessageChannel();
    worker.postMessage({ connect: name, kind }, [port2]);
    return port1;
  };
  return { send, connect };
}

const worker = HOST === "browser" ? workerTransport() : undefined;
const send: Send =
  worker?.send ?? ((path, body) => fetch(path, { method: "POST", body }).then((r) => r.text()));

export async function call(kind: string, name: string, method: string, ...args: unknown[]) {
  const reply = JSON.parse(await send(`/api/${kind}/${method}`, JSON.stringify({ name, args })));
  if (reply.error) throw new Error(reply.error);
  return reply.value ?? undefined;
}

/** A method of this page's app runtime. */
export const rt = (method: string, ...args: unknown[]) => call("runtime", RUNTIME, method, ...args);

/** A command by its token: the arguments are checked against the command's type. */
export const run = <A, R>(command: CommandToken<A, R>, args: A) =>
  rt("run", command.id, args) as Promise<R>;

/** "runtime": the view hub; "storage": this page serves the storages it holds to the runtime. */
type ConnectionKind = "runtime" | "storage";

/** A connection to runtime `name`'s view hub (or its storage connection). `onClose` hears a
 * WebSocket close (the runtime slept, the server restarted): the caller connects again. */
export async function connect(
  name: string,
  onClose?: () => void,
  kind: ConnectionKind = "runtime",
): Promise<Port> {
  if (worker) return worker.connect(name, kind);
  const url = new URL(`/ws/${kind}/${encodeURIComponent(name)}`, location.href);
  url.protocol = url.protocol.replace("http", "ws");
  const ws = new WebSocket(url);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error(`no connection to ${url}`));
  });
  ws.onclose = () => onClose?.();
  return socketPort(ws);
}
