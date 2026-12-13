// PROTOTYPE: the page. It holds no application logic. It connects to its app runtime's view hub
// (one subscriber connection: another tab or an agent is another), draws every surface the hub
// sends (A2UI), and sends back what the user does: typing as `setData` writes, button presses as
// A2UI `action`s on the surface's view object. It asks for the explorer once (`ShowExplorer`); the
// editors appear when anyone opens them. What only a page can do, it does itself: pick a local
// folder (a user gesture) and re-grant access.
//
// The JSON API (POST /api/<runtime|fragment|profile>/<method> { name, args }) and the connection,
// per host:
//   ?host=server   fetch, and a WebSocket to /ws/runtime/<name> on the server that serves this page
//   ?host=browser  the platform runs in this tab: CellB in a Dedicated Worker (cellb-host.ts), which
//                  answers the API and relays the runtime's WebSocket to a MessagePort
//
// The page imports fragments' api.ts only (command tokens: ids and argument types).

import { Mount, ShowExplorer } from "../fragments/explorer/api.ts";
import { FileContent } from "../fragments/files/api.ts";
import type { ClientModule } from "../src/a2ui/client.ts";
import type { ActionMessage } from "../src/a2ui/messages.ts";
import { folderHandles } from "../src/hosts/folder-handles.ts";
import type { ArgsOf, CommandToken } from "../src/model/tokens.ts";
import { type Port, SET_DATA, type ServerFrame, socketPort } from "../src/views/wire.ts";
import { createRenderer } from "./a2ui-renderer.ts";

const params = new URLSearchParams(location.search);
const HOST = params.get("host") ?? "server";
const RUNTIME = params.get("runtime") ?? "alice/notes";
const $ = (id: string) => document.getElementById(id) as HTMLElement;

type Send = (path: string, body: string) => Promise<string>;

const worker = HOST === "browser" ? workerTransport() : undefined;
const send: Send =
  worker?.send ?? ((path, body) => fetch(path, { method: "POST", body }).then((r) => r.text()));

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
  const connect = async (name: string): Promise<Port & { close(): void }> => {
    await ready;
    const { port1, port2 } = new MessageChannel();
    worker.postMessage({ connect: name }, [port2]);
    return Object.assign(port1, {
      onclose: null,
      close: () => port1.close(),
    });
  };
  return { send, connect };
}

async function call(kind: string, name: string, method: string, ...args: unknown[]) {
  const reply = JSON.parse(await send(`/api/${kind}/${method}`, JSON.stringify({ name, args })));
  if (reply.error) throw new Error(reply.error);
  return reply.value ?? undefined;
}

const rt = (method: string, ...args: unknown[]) => call("runtime", RUNTIME, method, ...args);

/** A command by its token: the arguments are checked against the command's type. */
const run = <A, R>(command: CommandToken<A, R>, args: A) =>
  rt("run", command.id, args) as Promise<R>;

// ---- surfaces: the explorer on the left, editors as tabs, anything else below ----------------

const tabs = $("tabs");
let active = "";

function activate(surfaceId: string) {
  active = surfaceId;
  for (const el of $("editor").children)
    (el as HTMLElement).hidden = (el as HTMLElement).dataset.surface !== surfaceId;
  for (const el of tabs.children)
    el.classList.toggle("active", (el as HTMLElement).dataset.surface === surfaceId);
  document.body.classList.toggle("editing", !!surfaceId); // phones: the editor over the tree
}

const renderer = createRenderer({
  place(surfaceId) {
    if (surfaceId === "explorer") return $("explorer");
    const el = document.createElement("section");
    el.dataset.surface = surfaceId;
    if (!surfaceId.startsWith("editor:")) return $("other").appendChild(el);
    $("editor").appendChild(el);
    const tab = Object.assign(document.createElement("button"), {
      type: "button",
      textContent: surfaceId.replace(/^editor:resource:\/\/[^/]+\//, ""),
      title: surfaceId,
    });
    tab.dataset.surface = surfaceId;
    tab.onclick = () => activate(surfaceId);
    tabs.appendChild(tab);
    activate(surfaceId); // a new editor comes to the front
    return el;
  },
  release(surfaceId) {
    for (const el of [...$("editor").children, ...tabs.children, ...$("other").children])
      if ((el as HTMLElement).dataset.surface === surfaceId) el.remove();
    if (active === surfaceId)
      activate((tabs.lastElementChild as HTMLElement | null)?.dataset.surface ?? "");
  },
  onAction: (message) => act(message),
  onWrite: (surfaceId, path, value) => write(surfaceId, path, value),
  context: { runtime: rt },
});

$("back").onclick = () => activate("");

/** The client halves of the runtime's fragments: each defines its A2UI components. */
async function loadClientModules() {
  for (const { module } of (await rt("clientModules")) as { module: string }[]) {
    const url = new URL(module, import.meta.url).href; // this module runs as build/app.js
    ((await import(/* @vite-ignore */ url)) as ClientModule).activate(renderer);
  }
}

// ---- the connection: hello, writes, actions, and their answers ---------------------------------

const CLIENT = `page-${Math.random().toString(36).slice(2, 8)}`;
let port: Port | undefined;
let next = 0;
const waiting = new Map<string, string>(); // call id -> what the status line says
/** Typing is sent 150 ms after the last key, per field; an action flushes first. */
const typing = new Map<string, { timer: ReturnType<typeof setTimeout>; flush: () => void }>();

function frame(data: object) {
  port?.postMessage(JSON.stringify(data));
}

function status(text: string) {
  $("status").textContent = text;
}

function write(surfaceId: string, path: string, value: unknown) {
  const key = `${surfaceId} ${path}`;
  clearTimeout(typing.get(key)?.timer);
  const flush = () => {
    typing.delete(key);
    const functionCallId = `${CLIENT}-${++next}`;
    frame({
      version: "1.0",
      callAgentFunction: {
        surfaceId,
        functionCallId,
        callFunction: { call: SET_DATA, args: { path, value } },
      },
    });
  };
  typing.set(key, { timer: setTimeout(flush, 150), flush });
}

function act(message: ActionMessage) {
  for (const t of [...typing.values()]) {
    clearTimeout(t.timer);
    t.flush();
  }
  const actionId = `${CLIENT}-${++next}`;
  waiting.set(actionId, message.action.name);
  status(`${message.action.name}…`);
  frame({ ...message, action: { ...message.action, actionId } });
}

function receive(data: unknown) {
  const f = JSON.parse(String(data)) as ServerFrame;
  if ("agentFunctionResponse" in f) {
    const { functionCallId, error } = f.agentFunctionResponse;
    if (error) status(error.message);
    else if (waiting.has(functionCallId)) status("");
    waiting.delete(functionCallId);
  } else renderer.process([f]);
}

async function connect() {
  const p: Port & { close?(): void } = worker
    ? await worker.connect(RUNTIME)
    : await new Promise<Port>((resolve, reject) => {
        const url = new URL(`/ws/runtime/${encodeURIComponent(RUNTIME)}`, location.href);
        url.protocol = url.protocol.replace("http", "ws");
        const ws = new WebSocket(url);
        ws.onopen = () => resolve(socketPort(ws));
        ws.onerror = () => reject(new Error(`no connection to ${url}`));
        // The runtime slept or the server restarted: connect again, keeping the surfaces.
        ws.onclose = () => setTimeout(() => connect().catch((e) => status(String(e))), 1000);
      });
  port = p;
  p.addEventListener("message", (e) => receive(e.data));
  p.start?.();
  frame({ hello: { clientId: CLIENT, knownSurfaces: [...renderer.surfaces.keys()] } });
}

async function boot() {
  let info: { backends: string[] };
  try {
    info = await rt("describe");
  } catch {
    const [owner] = RUNTIME.split("/");
    await rt("create", { id: RUNTIME, owner, application: "org.example.notes-app" });
    await rt("call", "resource://notes/readme.md", FileContent.id, "write", [
      "# Welcome\n\nEdit me, then Save.\n\n## Next\n\nOpen another note.",
    ]);
    info = await rt("describe");
  }
  $("host").textContent =
    `${HOST === "browser" ? "CellB in this tab" : "server"} · ${RUNTIME} · storages: ${info.backends.join(", ")}`;
  $("local").hidden = !info.backends.includes("local");
  $("regrant").hidden = !info.backends.includes("local");
  await loadClientModules();
  await connect();
  await run(ShowExplorer, {});
}

type PickerWindow = typeof window & {
  showDirectoryPicker(o: { mode: string }): Promise<FileSystemDirectoryHandle>;
};
type Grantable = FileSystemDirectoryHandle & {
  requestPermission(o: { mode: string }): Promise<string>;
};

$("local").onclick = async () => {
  const folder = await (window as PickerWindow).showDirectoryPicker({ mode: "readwrite" });
  const name = folder.name.replace(/[^\w.-]+/g, "-");
  await folderHandles.put(name, folder);
  const args: ArgsOf<typeof Mount> = { name, backend: "local", handle: name };
  await run(Mount, args).catch((e) => status(String(e.message ?? e)));
};

$("regrant").onclick = async () => {
  for (const key of await folderHandles.keys())
    await ((await folderHandles.get(key)) as Grantable).requestPermission({ mode: "readwrite" });
  await rt("call", "workspace://", "runtime/views", "reload", ["explorer"]).catch(() => {});
};

// For the scenario run in a browser (scripts/run.ts browser): the same API as every other host.
// `connect`/`send` give the scenario connections of this page's own kind (scripts/run.ts browser):
// each frame received goes to `window.pmFrame(id, data)`, which the runner exposes.
const bridged: Port[] = [];
Object.assign(window, {
  pm: {
    call,
    async connect(name: string) {
      const p = worker ? await worker.connect(name) : undefined;
      if (!p) throw new Error("pm.connect needs ?host=browser");
      const id = bridged.push(p) - 1;
      p.addEventListener("message", (e) =>
        (window as unknown as { pmFrame(i: number, d: unknown): void }).pmFrame(id, e.data),
      );
      p.start?.();
      return id;
    },
    send: (id: number, data: string) => bridged[id]?.postMessage(data),
    handles: folderHandles,
    booted: params.get("boot") === "none" ? Promise.resolve() : boot(),
  },
});
