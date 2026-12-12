// PROTOTYPE: the page. It holds no application logic: it asks the app runtime for the explorer
// surface (the explorer fragment's `explorer/show`), draws what comes back (A2UI), and sends each
// Button press back as an A2UI `action` (runtime.action), drawing the reply. The one thing it
// does itself is what only a page can do: pick a local folder (a user gesture) and re-grant access.
//
// Two transports, one API (POST /api/<runtime|fragment|profile>/<method> { name, args }):
//   ?host=server   fetch to the server that serves this page (run.mjs serve node|workerd|cellb)
//   ?host=browser  the platform runs in this tab: CellB in a Dedicated Worker (cellb-host.js)
import { handles } from "../src/hosts/handles.js";
import { createRenderer } from "./a2ui.js";

const params = new URLSearchParams(location.search);
const HOST = params.get("host") ?? "server";
const RUNTIME = params.get("runtime") ?? "alice/notes";
const $ = (id) => document.getElementById(id);

const send =
  HOST === "browser"
    ? workerTransport()
    : (path, body) => fetch(path, { method: "POST", body }).then((r) => r.text());

function workerTransport() {
  const worker = new Worker(
    new URL("./cellb-host.js", import.meta.url) /* this module runs as build/app.js */,
    { type: "module" },
  );
  const pending = new Map();
  let next = 0;
  const ready = new Promise((resolve, reject) => {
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

async function call(kind, name, method, ...args) {
  const reply = JSON.parse(await send(`/api/${kind}/${method}`, JSON.stringify({ name, args })));
  if (reply.error) throw new Error(reply.error);
  return reply.value ?? undefined;
}

const rt = (method, ...args) => call("runtime", RUNTIME, method, ...args);

const renderer = createRenderer({
  slots: { explorer: $("explorer"), editor: $("editor") },
  fallback: $("other"),
  onAction: (message) => act(message),
  context: { runtime: (method, ...args) => rt(method, ...args) },
});

/** The client halves of the runtime's fragments: each defines its A2UI components. */
async function loadClientModules() {
  for (const { module } of await rt("clientModules")) {
    const url = new URL(module, import.meta.url).href; // this module runs as build/app.js
    (await import(url)).activate(renderer);
  }
}

async function act(message) {
  try {
    $("status").textContent = `${message.action.name}…`;
    renderer.process(await rt("action", message));
    $("status").textContent = "";
  } catch (e) {
    $("status").textContent = String(e.message ?? e);
  }
}

const action = (name, context) => ({
  version: "1.0",
  action: {
    name,
    surfaceId: "page",
    sourceComponentId: "toolbar",
    timestamp: new Date().toISOString(),
    context,
  },
});

async function boot() {
  let info;
  try {
    info = await rt("describe");
  } catch {
    const [owner] = RUNTIME.split("/");
    await rt("create", { id: RUNTIME, owner, application: "org.example.notes-app" });
    await rt("call", "resource://notes/readme.md", "files/content", "write", [
      "# Welcome\n\nEdit me, then Save.\n\n## Next\n\nOpen another note.",
    ]);
    info = await rt("describe");
  }
  $("host").textContent =
    `${HOST === "browser" ? "CellB in this tab" : "server"} · ${RUNTIME} · storages: ${info.backends.join(", ")}`;
  $("local").hidden = !info.backends.includes("local");
  $("regrant").hidden = !info.backends.includes("local");
  await loadClientModules();
  renderer.process(await rt("run", "explorer/show"));
}

$("local").onclick = async () => {
  const folder = await showDirectoryPicker({ mode: "readwrite" });
  const name = folder.name.replace(/[^\w.-]+/g, "-");
  await handles.put(name, folder);
  await act(action("explorer/mount", { name, backend: "local", handle: name }));
};

$("regrant").onclick = async () => {
  for (const key of await handles.keys())
    await (await handles.get(key)).requestPermission({ mode: "readwrite" });
  renderer.process(await rt("run", "explorer/show"));
};

// For the scenario run in a browser (run.mjs browser): the same API as every other host.
window.pm = { call, handles, booted: params.get("boot") === "none" ? Promise.resolve() : boot() };
