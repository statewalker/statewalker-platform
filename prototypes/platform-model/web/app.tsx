// PROTOTYPE: the page. It holds no application logic: it connects to its app runtime's view hub
// as one subscriber (another tab or an agent is another), and shows every surface the hub sends.
//
//   - the state: shared-views' ClientStub (writes and runs, pending, refusals), mirrored into
//     web_core and drawn by shared-views-react, with this page's components (web/components.tsx:
//     shadcn/ui on Tailwind);
//   - the layout: DockView, themed by the same shadcn tokens (web/styles.css). The explorer is a
//     panel on the left, every other surface a panel in the editors' group. Closing a panel runs
//     the object's `close` action: it closes for every connection, as the objects are shared. A
//     surface the hub deletes closes its panel;
//   - phones (#635): below 768 px, no docking: one surface at a time, chosen in a tab strip.
//
// What only a page can do it does itself: pick a local folder and re-grant access to it.

import {
  type DockviewApi,
  DockviewReact,
  type DockviewReadyEvent,
  type IDockviewPanelProps,
} from "dockview-react";
import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { Mount, ShowExplorer } from "../fragments/explorer/api.ts";
import { FileContent } from "../fragments/files/api.ts";
import type { ClientModule } from "../src/a2ui/client.ts";
import { folderHandles } from "../src/hosts/folder-handles.ts";
import { ClientStub, type Port } from "../src/views/shared-views/index.ts";
import { pageRegistry } from "./components.tsx";
import { BOOT, call, connect, HOST, RUNTIME, rt, run } from "./platform.ts";
import { type SurfaceMirror, useSurfaceMirror, ViewsSurface } from "./shared-views-react/index.ts";
import { Button } from "./ui/button.tsx";
import { Badge } from "./ui/card.tsx";
import { cn } from "./ui/utils.ts";

const EXPLORER = "explorer";
const MirrorCtx = createContext<SurfaceMirror | undefined>(undefined);

/** "editor:resource://notes/docs/a.md#files/text-editor" -> "docs/a.md · text-editor" */
const titleOf = (surfaceId: string) => {
  if (surfaceId === EXPLORER) return "Explorer";
  const m = surfaceId.match(/^editor:resource:\/\/[^/]+\/([^#]+)(?:#.*\/(.*))?$/);
  return m ? `${m[1]}${m[2] ? ` · ${m[2]}` : ""}` : surfaceId;
};

/** The surfaces the mirror shows, in arrival order; re-renders on every create and delete. */
function useSurfaceIds(mirror: SurfaceMirror | undefined): string[] {
  const subscribe = (cb: () => void) => mirror?.onChange(cb) ?? (() => {});
  const snapshot = () => mirror?.surfaceIds().join("\n") ?? "";
  return useSyncExternalStore(subscribe, snapshot).split("\n").filter(Boolean);
}

function SurfacePanel({ params }: IDockviewPanelProps<{ surfaceId: string }>) {
  const mirror = useContext(MirrorCtx);
  return (
    <div
      className="h-full overflow-auto bg-background p-4 max-md:p-3"
      data-panel={params.surfaceId}
    >
      {mirror ? <ViewsSurface mirror={mirror} surfaceId={params.surfaceId} /> : null}
    </div>
  );
}

function Dock({ mirror, client }: { mirror: SurfaceMirror; client: ClientStub }) {
  const [api, setApi] = useState<DockviewApi>();
  const ids = useSurfaceIds(mirror);
  const [closing] = useState(() => new Set<string>());

  // Panels follow the surfaces: one per surface, gone with it.
  useEffect(() => {
    if (!api) return;
    for (const id of ids) {
      if (api.getPanel(id)) continue;
      const editor = api.panels.find((p) => p.id !== EXPLORER);
      const explorer = api.getPanel(EXPLORER);
      api.addPanel({
        id,
        component: "surface",
        title: titleOf(id),
        params: { surfaceId: id },
        ...(id === EXPLORER
          ? editor
            ? { position: { referencePanel: editor.id, direction: "left" } }
            : {}
          : editor
            ? { position: { referencePanel: editor.id, direction: "within" } }
            : explorer
              ? { position: { referencePanel: EXPLORER, direction: "right" } }
              : {}),
      });
      if (id === EXPLORER || (!editor && explorer))
        api.getPanel(EXPLORER)?.group.api.setSize({ width: 340 });
    }
    for (const panel of api.panels)
      if (!ids.includes(panel.id)) {
        closing.add(panel.id);
        panel.api.close();
      }
  }, [api, ids, closing]);

  // A panel the person closes: the object's `close` (the explorer only hides).
  useEffect(() => {
    const off = api?.onDidRemovePanel((panel) => {
      if (closing.delete(panel.id) || panel.id === EXPLORER) return;
      if (client.surface(panel.id)) void client.run(panel.id, { name: "close" });
    });
    return () => off?.dispose();
  }, [api, client, closing]);

  return (
    <DockviewReact
      className="flex-1"
      theme={{ name: "shadcn", className: "dockview-theme-shadcn" }}
      components={{ surface: SurfacePanel }}
      onReady={(e: DockviewReadyEvent) => setApi(e.api)}
    />
  );
}

/** Phones: one surface at a time; a new editor comes to the front. */
function Stack({ mirror }: { mirror: SurfaceMirror }) {
  const ids = useSurfaceIds(mirror);
  const [active, setActive] = useState(EXPLORER);
  const [seen, setSeen] = useState<string[]>([]);
  useEffect(() => {
    const added = ids.filter((id) => !seen.includes(id) && id !== EXPLORER);
    if (added.length) setActive(added[added.length - 1]);
    else if (!ids.includes(active)) setActive(EXPLORER);
    setSeen(ids);
  }, [ids, seen, active]);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <nav className="flex gap-1 overflow-x-auto border-b bg-muted px-2 py-1.5" aria-label="Views">
        {ids.map((id) => (
          <Button
            key={id}
            size="sm"
            variant={id === active ? "secondary" : "ghost"}
            className={cn(id === active && "bg-background shadow-xs")}
            onClick={() => setActive(id)}
          >
            {id === EXPLORER ? "Files" : titleOf(id)}
          </Button>
        ))}
      </nav>
      <div className="min-h-0 flex-1 overflow-auto p-3" data-panel={active}>
        <ViewsSurface mirror={mirror} surfaceId={active} />
      </div>
    </div>
  );
}

function useNarrow() {
  const query = "(max-width: 767px)";
  return useSyncExternalStore(
    (cb) => {
      const m = matchMedia(query);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => matchMedia(query).matches,
  );
}

type PickerWindow = typeof window & {
  showDirectoryPicker(o: { mode: string }): Promise<FileSystemDirectoryHandle>;
};
type Grantable = FileSystemDirectoryHandle & {
  requestPermission(o: { mode: string }): Promise<string>;
};

function Header({ backends, onExplorer }: { backends: string[]; onExplorer(): void }) {
  const [dark, setDark] = useState(false);
  useEffect(() => void document.documentElement.classList.toggle("dark", dark), [dark]);
  const local = backends.includes("local");
  return (
    <header className="flex flex-wrap items-center gap-2 border-b bg-sidebar px-4 py-2">
      <strong className="mr-1 text-sm font-semibold">Notes</strong>
      <Badge>{HOST === "browser" ? "CellB in this tab" : "server"}</Badge>
      <Badge className="max-md:hidden">{RUNTIME}</Badge>
      <span className="text-xs text-muted-foreground max-md:hidden">
        storages: {backends.join(", ")}
      </span>
      <span className="ml-auto flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={onExplorer} className="max-md:hidden">
          Explorer
        </Button>
        {local ? (
          <>
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                const picker = window as PickerWindow;
                const folder = await picker.showDirectoryPicker({ mode: "readwrite" });
                const name = folder.name.replace(/[^\w.-]+/g, "-");
                await folderHandles.put(name, folder);
                await run(Mount, { name, backend: "local", handle: name });
              }}
            >
              Mount a local folder…
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                for (const key of await folderHandles.keys())
                  await ((await folderHandles.get(key)) as Grantable).requestPermission({
                    mode: "readwrite",
                  });
                await rt("call", "workspace://", "runtime/views", "reload", [EXPLORER]);
              }}
            >
              Grant folder access again
            </Button>
          </>
        ) : null}
        <Button size="sm" variant="ghost" onClick={() => setDark(!dark)} aria-label="Dark mode">
          {dark ? "Light" : "Dark"}
        </Button>
      </span>
    </header>
  );
}

function App({
  client,
  registry,
  backends,
}: {
  client: ClientStub;
  registry: ReturnType<typeof pageRegistry>["registry"];
  backends: string[];
}) {
  const mirror = useSurfaceMirror(client, { registry });
  const narrow = useNarrow();
  // For checks from outside (scripts/run.ts): what web_core refused is `pm.mirror.errors`.
  useEffect(
    () => void Object.assign((window as unknown as { pm: object }).pm, { mirror }),
    [mirror],
  );
  const [dockKey, setDockKey] = useState(0);
  return (
    <MirrorCtx.Provider value={mirror}>
      <div className="flex h-dvh flex-col">
        <Header
          backends={backends}
          // the explorer panel, closed by the person: a fresh layout shows it again
          onExplorer={() => setDockKey((k) => k + 1)}
        />
        {mirror ? (
          narrow ? (
            <Stack mirror={mirror} />
          ) : (
            <Dock key={dockKey} mirror={mirror} client={client} />
          )
        ) : null}
      </div>
    </MirrorCtx.Provider>
  );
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
  // The fragments' client halves define their components before the first surface arrives.
  const page = pageRegistry({ runtime: rt });
  for (const { module } of (await rt("clientModules")) as { module: string }[]) {
    const url = new URL(module, import.meta.url).href; // this module runs as build/app.js
    ((await import(/* @vite-ignore */ url)) as ClientModule).activate(page);
  }
  const client = new ClientStub(`page-${Math.random().toString(36).slice(2, 8)}`);
  const attach = async () => {
    // A closed socket (the runtime slept, the server restarted): connect again, keeping the
    // surfaces; the hello names them and the hub resumes them.
    client.connect(await connect(RUNTIME, () => setTimeout(() => void attach(), 1000)));
  };
  await attach();
  createRoot(document.getElementById("root") as HTMLElement).render(
    <App client={client} registry={page.registry} backends={info.backends} />,
  );
  await run(ShowExplorer, {});
}

// For the scenario run in a browser (scripts/run.ts browser): the same JSON API as every other
// host, and connections of this page's own kind, bridged: each frame received goes to
// `window.pmFrame(id, data)`, which the runner exposes; `send` posts one.
const bridged: Port[] = [];
Object.assign(window, {
  pm: {
    call,
    async connect(name: string) {
      const p = await connect(name);
      const id = bridged.push(p) - 1;
      p.addEventListener("message", (e) =>
        (window as unknown as { pmFrame(i: number, d: unknown): void }).pmFrame(id, e.data),
      );
      p.start?.();
      return id;
    },
    send: (id: number, data: string) => bridged[id]?.postMessage(data),
    handles: folderHandles,
    booted: BOOT ? boot() : Promise.resolve(),
  },
});
