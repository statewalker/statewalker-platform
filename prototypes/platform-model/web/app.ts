// PROTOTYPE: the page. It holds no application logic: it asks the app runtime for the explorer
// surface (the explorer fragment's `ShowExplorer`), draws what comes back (A2UI), and sends each
// Button press back as an A2UI `action` (runtime.action), drawing the reply. The one thing it
// does itself is what only a page can do: pick a local folder (a user gesture) and re-grant access.
//
// Two transports, one API (POST /api/<runtime|fragment|profile>/<method> { name, args }):
//   ?host=server   fetch to the server that serves this page (scripts/run.ts serve node|cellb)
//   ?host=browser  the platform runs in this tab: CellB in a Dedicated Worker (cellb-host.ts)
//
// The page imports fragments' api.ts only (command tokens: ids and argument types).

import { Mount, ShowExplorer } from "../fragments/explorer/api.ts";
import { FileContent } from "../fragments/files/api.ts";
import type { ClientModule } from "../src/a2ui/client.ts";
import type { A2uiMessage, ActionMessage } from "../src/a2ui/messages.ts";
import { folderHandles } from "../src/hosts/folder-handles.ts";
import type { ArgsOf, CommandToken } from "../src/model/tokens.ts";
import { createRenderer } from "./a2ui-renderer.ts";

const params = new URLSearchParams(location.search);
const HOST = params.get("host") ?? "server";
const RUNTIME = params.get("runtime") ?? "alice/notes";
const $ = (id: string) => document.getElementById(id) as HTMLElement;

type Send = (path: string, body: string) => Promise<string>;

const send: Send =
  HOST === "browser"
    ? workerTransport()
    : (path, body) => fetch(path, { method: "POST", body }).then((r) => r.text());

function workerTransport(): Send {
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
  return async (path, body) => {
    await ready;
    const id = next++;
    return new Promise((resolve) => {
      pending.set(id, resolve);
      worker.postMessage({ id, path, body });
    });
  };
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

const renderer = createRenderer({
  slots: { explorer: $("explorer"), editor: $("editor") },
  fallback: $("other"),
  onAction: (message) => act(message),
  context: { runtime: rt },
});

/** The client halves of the runtime's fragments: each defines its A2UI components. */
async function loadClientModules() {
  for (const { module } of (await rt("clientModules")) as { module: string }[]) {
    const url = new URL(module, import.meta.url).href; // this module runs as build/app.js
    ((await import(/* @vite-ignore */ url)) as ClientModule).activate(renderer);
  }
}

async function act(message: ActionMessage) {
  try {
    $("status").textContent = `${message.action.name}…`;
    renderer.process((await rt("action", message)) as A2uiMessage[]);
    $("status").textContent = "";
  } catch (e) {
    $("status").textContent = String((e as Error).message ?? e);
  }
}

const action = <A extends object>(
  command: CommandToken<A, unknown>,
  context: A,
): ActionMessage => ({
  version: "1.0",
  action: {
    name: command.id,
    surfaceId: "page",
    sourceComponentId: "toolbar",
    timestamp: new Date().toISOString(),
    context: context as Record<string, unknown>,
  },
});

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
  renderer.process(await run(ShowExplorer, {}));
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
  await act(action(Mount, args));
};

$("regrant").onclick = async () => {
  for (const key of await folderHandles.keys())
    await ((await folderHandles.get(key)) as Grantable).requestPermission({ mode: "readwrite" });
  renderer.process(await run(ShowExplorer, {}));
};

// For the scenario run in a browser (scripts/run.ts browser): the same API as every other host.
Object.assign(window, {
  pm: {
    call,
    handles: folderHandles,
    booted: params.get("boot") === "none" ? Promise.resolve() : boot(),
  },
});
