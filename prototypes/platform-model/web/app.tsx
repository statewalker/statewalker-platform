// PROTOTYPE: the page. It holds no application logic: it connects to its app runtime's view hub
// as one subscriber (another tab or an agent is another), and shows every surface the hub sends.
//
//   - the state: shared-views' ClientStub (writes and runs, pending, refusals), mirrored into
//     web_core and drawn by shared-views-react, with this page's components (web/components.tsx:
//     shadcn/ui on Tailwind);
//   - the chrome: the workbench object's surface, drawn in the header as the menu bar, with its
//     dialogs and notifications (web/workbench.tsx); the settings object, while open, as a modal
//     (web/settings-dialog.tsx);
//   - the layout: DockView, themed by the same shadcn tokens (web/styles.css). The explorer is a
//     panel on the left, File Properties on the right, every other surface a panel in the
//     editors' group. Closing a panel runs the object's `close` action: it closes for every
//     connection, as the objects are shared. A surface the hub deletes closes its panel;
//   - phones (#635): below 768 px, no docking: one surface at a time, chosen in a tab strip.
//
// What only a page can do it does itself, as items of the menus: pick a local folder, re-grant
// access to it, dark mode.

import {
  type DockviewApi,
  DockviewReact,
  type DockviewReadyEvent,
  type IDockviewPanelProps,
} from "dockview-react";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createRoot } from "react-dom/client";
import { Mount, Refresh, ShowExplorer } from "../fragments/explorer/api.ts";
import { WriteFile } from "../fragments/files/api.ts";
import { ShowWorkbench } from "../fragments/workbench/api.ts";
import type { ClientModule } from "../src/a2ui/client.ts";
import { folderHandles } from "../src/hosts/folder-handles.ts";
import { ClientStub, type Port } from "../src/views/shared-views/index.ts";
import { pageRegistry } from "./components.tsx";
import { APPLICATION, BOOT, call, connect, HOST, RUNTIME, rt, run } from "./platform.ts";
import { type SurfaceMirror, useSurfaceMirror, ViewsSurface } from "./shared-views-react/index.ts";
import { Button } from "./ui/button.tsx";
import { Badge } from "./ui/card.tsx";
import type { MenuEntry } from "./ui/menu.tsx";
import { cn } from "./ui/utils.ts";
import { PageItems, PageTexts, useModel, useT } from "./workbench.tsx";

const EXPLORER = "explorer";
const PROPERTIES = "properties";
const WORKBENCH = "workbench";
const SETTINGS = "settings";
/** Surfaces that are not panels: the workbench is the header's menu bar, settings a dialog. */
const notPanel = (id: string) => id === WORKBENCH || id === SETTINGS;
const MirrorCtx = createContext<SurfaceMirror | undefined>(undefined);

/** "editor:resource://notes/docs/a.md#files/text-editor" -> "docs/a.md · text-editor" */
const TITLES: Record<string, [key: string, english: string]> = {
  [EXPLORER]: ["panel.explorer", "Explorer"],
  [PROPERTIES]: ["panel.properties", "Properties"],
  storages: ["panel.storages", "S3 Storages"],
};
const titleOf = (surfaceId: string, t: ReturnType<typeof useT>) => {
  const known = TITLES[surfaceId];
  if (known) return t(...known);
  if (surfaceId.startsWith("panel-"))
    return t("panel.files", "Panel {n}", { n: Number(surfaceId.slice(6)) });
  // a file of another project than the default one ("notes") says which
  const m = surfaceId.match(/^editor:resource:\/\/([^/]+)\/([^#]+)(?:#.*\/(.*))?$/);
  return m
    ? `${m[2]}${m[1] !== "notes" ? ` · ${m[1]}` : ""}${m[3] ? ` · ${m[3]}` : ""}`
    : surfaceId;
};

/** The surfaces the mirror shows, in arrival order; re-renders on every create and delete. */
function useSurfaceIds(mirror: SurfaceMirror | undefined): string[] {
  const subscribe = (cb: () => void) => mirror?.onChange(cb) ?? (() => {});
  const snapshot = () => mirror?.surfaceIds().join("\n") ?? "";
  return useSyncExternalStore(subscribe, snapshot)
    .split("\n")
    .filter((id) => id && !notPanel(id));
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
  const t = useT();
  const [api, setApi] = useState<DockviewApi>();
  const ids = useSurfaceIds(mirror);
  const [closing] = useState(() => new Set<string>());

  // Panels follow the surfaces: one per surface, gone with it.
  useEffect(() => {
    if (!api) return;
    for (const id of ids) {
      if (api.getPanel(id)) continue;
      const editor = api.panels.find((p) => p.id !== EXPLORER && p.id !== PROPERTIES);
      const explorer = api.getPanel(EXPLORER);
      const position =
        id === EXPLORER
          ? editor && { referencePanel: editor.id, direction: "left" as const }
          : id === PROPERTIES
            ? (editor ?? explorer) && {
                referencePanel: (editor ?? explorer)?.id as string,
                direction: "right" as const,
              }
            : editor
              ? { referencePanel: editor.id, direction: "within" as const }
              : explorer && { referencePanel: EXPLORER, direction: "right" as const };
      api.addPanel({
        id,
        component: "surface",
        title: titleOf(id, t),
        params: { surfaceId: id },
        ...(position ? { position } : {}),
      });
      if (id === EXPLORER || (!editor && explorer))
        api.getPanel(EXPLORER)?.group.api.setSize({ width: 340 });
      if (id === PROPERTIES) api.getPanel(PROPERTIES)?.group.api.setSize({ width: 300 });
    }
    for (const panel of api.panels)
      if (!ids.includes(panel.id)) {
        closing.add(panel.id);
        panel.api.close();
      }
  }, [api, ids, closing, t]);

  // A change of language retitles the panels.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `t` changes with the texts
  useEffect(() => {
    for (const panel of api?.panels ?? []) panel.api.setTitle(titleOf(panel.id, t));
  }, [api, useContext(PageTexts)]);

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
  const t = useT();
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
      <nav
        className="flex gap-1 overflow-x-auto border-b bg-muted px-2 py-1.5"
        aria-label={t("views", "Views")}
      >
        {ids.map((id) => (
          <Button
            key={id}
            size="sm"
            variant={id === active ? "secondary" : "ghost"}
            className={cn(id === active && "bg-background shadow-xs")}
            onClick={() => setActive(id)}
          >
            {id === EXPLORER ? t("stack.files", "Files") : titleOf(id, t)}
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

function Header({ children }: { children: React.ReactNode }) {
  const t = useT();
  return (
    <header className="flex flex-wrap items-center gap-2 border-b bg-sidebar px-3 py-1.5">
      <strong className="mr-2 text-sm font-semibold">Files</strong>
      {children}
      <span className="ml-auto flex items-center gap-2 max-md:hidden">
        <Badge>
          {HOST === "browser" ? t("host.browser", "CellB in this tab") : t("host.server", "server")}
        </Badge>
        <Badge>{RUNTIME}</Badge>
      </span>
    </header>
  );
}

/** What only a page can do, as menu items: pick a local folder (a user gesture), re-grant it. */
function usePageItems(backends: string[]): Record<string, MenuEntry[]> {
  const t = useT();
  const local = backends.includes("local");
  return {
    file: local
      ? [
          {
            label: t("menu.mountLocal", "Mount a Local Folder…"),
            onSelect: async () => {
              const picker = window as PickerWindow;
              const folder = await picker.showDirectoryPicker({ mode: "readwrite" });
              const name = folder.name
                .toLowerCase()
                .replace(/[^a-z0-9-]+/g, "-")
                .slice(0, 40);
              await folderHandles.put(name, folder);
              await run(Mount, { name, backend: "local", handle: name });
            },
          },
          {
            label: t("menu.grantAgain", "Grant Folder Access Again"),
            onSelect: async () => {
              for (const key of await folderHandles.keys())
                await ((await folderHandles.get(key)) as Grantable).requestPermission({
                  mode: "readwrite",
                });
              await run(Refresh, {});
            },
          },
        ]
      : [],
  };
}

/** The user's preferences, from the workbench object (the settings it reads): the texts and the
 * language for everything under it, the theme and `lang` on the document. */
function Preferences({ client, children }: { client: ClientStub; children: React.ReactNode }) {
  const wb = useModel(client, WORKBENCH);
  const locale = String(wb.locale ?? "en");
  const texts = wb.texts as Record<string, string> | undefined;
  const value = useMemo(() => ({ locale, texts: texts ?? {} }), [locale, texts]);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", wb.theme === "dark");
  }, [wb.theme]);
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  return <PageTexts.Provider value={value}>{children}</PageTexts.Provider>;
}

type AppProps = {
  client: ClientStub;
  registry: ReturnType<typeof pageRegistry>["registry"];
  backends: string[];
};

function App(props: AppProps) {
  return (
    <Preferences client={props.client}>
      <Shell {...props} />
    </Preferences>
  );
}

function Shell({ client, registry, backends }: AppProps) {
  const mirror = useSurfaceMirror(client, { registry });
  const narrow = useNarrow();
  // For checks from outside (scripts/run.ts): what web_core refused is `pm.mirror.errors`.
  useEffect(
    () => void Object.assign((window as unknown as { pm: object }).pm, { mirror }),
    [mirror],
  );
  const items = usePageItems(backends);
  const ids = useSurfaceIds(mirror);
  // The explorer panel, closed by the person, comes back with View > Explorer: a fresh layout.
  const [dockKey, setDockKey] = useState(0);
  const explorerOpen = useRef(true);
  useEffect(() => {
    const open = ids.includes(EXPLORER);
    if (open && !explorerOpen.current) setDockKey((k) => k + 1);
    explorerOpen.current = open;
  }, [ids]);
  return (
    <MirrorCtx.Provider value={mirror}>
      <PageItems.Provider value={items}>
        <div className="flex h-dvh flex-col">
          <Header>
            {mirror && client.surface(WORKBENCH) ? (
              <ViewsSurface mirror={mirror} surfaceId={WORKBENCH} />
            ) : null}
          </Header>
          {mirror && client.surface(SETTINGS) ? (
            <ViewsSurface mirror={mirror} surfaceId={SETTINGS} />
          ) : null}
          {mirror ? (
            narrow ? (
              <Stack mirror={mirror} />
            ) : (
              <Dock key={dockKey} mirror={mirror} client={client} />
            )
          ) : null}
        </div>
      </PageItems.Provider>
    </MirrorCtx.Provider>
  );
}

async function boot() {
  let info: { backends: string[] };
  try {
    info = await rt("describe");
  } catch {
    const [owner] = RUNTIME.split("/");
    await rt("create", { id: RUNTIME, owner, application: APPLICATION });
    for (const [uri, text] of Object.entries(SEED)) await run(WriteFile, { uri, text });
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
  await run(ShowWorkbench, {});
  await run(ShowExplorer, {});
}

/** A new runtime's first files (apps/files seeds its browser storage alike). */
const SEED: Record<string, string> = {
  "resource://notes/welcome.md":
    "# Welcome\n\nThe files app on the platform model. Right-click an entry for its menu, drag it onto a folder, or use File and Edit.\n\n## Storages\n\nFile > Add S3 Storage… mounts a bucket.\n",
  "resource://notes/notes/ideas.md":
    "# Ideas\n\n- A file panel per folder\n- S3 beside the browser\n",
  "resource://notes/notes/todo.txt": "buy milk\nwrite the report\n",
  "resource://notes/data/sample.json": '{\n  "name": "sample",\n  "items": [1, 2, 3]\n}\n',
};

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
