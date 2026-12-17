// PROTOTYPE: the page. It holds no application logic: it connects to its app runtime's view hub
// as one subscriber (another tab or an agent is another), and shows every surface the hub sends.
//
//   - the state: webrun-views' ClientStub (writes and runs, pending, refusals), mirrored into
//     web_core and drawn by webrun-views-react (shadcn/ui on Tailwind), with this page's
//     components (web/components.tsx);
//   - the chrome: the workbench object's surface, drawn in the header as the menu bar, with its
//     dialogs and notifications (web/workbench.tsx); the settings object, while open, as a modal
//     (web/settings-dialog.tsx);
//   - the layout: DockView, themed by the same shadcn tokens (web/styles.css). The explorer is a
//     panel on the left, File Properties on the right, every other surface a panel in the
//     editors' group. Closing a panel runs the object's `close` action: it closes for every
//     connection, as the objects are shared. A surface the hub deletes closes its panel;
//   - phones (#635): below 768 px wide, or below 1024 and 480 high (landscape), no docking: one
//     surface at a time, chosen in a tab strip; on a touch screen 44 px targets and long presses.
//
// What only a page can do it does itself, as items of the menus: mount a folder the person picks
// or a directory of this browser's private storage, re-grant access. Those storages the page
// serves to the runtime, on every host (web/page-storages.ts).

import type { ClientModule } from "@statewalker/core.a2ui";
import { folderHandles } from "@statewalker/core.host.browser";
import {
  type AttachSnapshot,
  attachWorkspace,
  type ClientHalf,
  isRuntimeEvent,
  type RuntimeLink,
} from "@statewalker/core.kernel";
import { isExplorerId, MOUNTS_VIEW, Refresh, ShowExplorer } from "@statewalker/system.explorer/api";
import { WriteFile } from "@statewalker/system.files/api";
import { ShowWorkbench } from "@statewalker/system.workbench/api";
import type { PointMenuEntry } from "@statewalker/ui.view.shadcn";
import { Badge, Button, cn, fileIconName, Icon, setAssetBase } from "@statewalker/ui.view.shadcn";
import { ClientStub, type Port } from "@statewalker/webrun-views";
import {
  type SurfaceMirror,
  useSurfaceMirror,
  ViewsSurface,
} from "@statewalker/webrun-views-react";
import {
  type DockviewApi,
  DockviewReact,
  type DockviewReadyEvent,
  type IDockviewPanelHeaderProps,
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
import { pageRegistry } from "./components.tsx";
import { type DirectoryLike, migrateFilesAppData } from "./files-app-data.ts";
import {
  mountBrowserStorage,
  mountLocalFolder,
  pageStorages,
  servePageStorages,
} from "./page-storages.ts";
import { APPLICATION, BOOT, call, connect, content, HOST, RUNTIME, rt, run } from "./platform.ts";
import { pageVault, VaultDialog } from "./vault.tsx";
import { PageItems, PageTexts, runOn, useModel, useNarrow, useT } from "./workbench.tsx";

const EXPLORER = "explorer";
const PROPERTIES = "properties";
const WORKBENCH = "workbench";
const SETTINGS = "settings";
/** Surfaces that are not panels: the workbench is the header's menu bar, settings a dialog, and
 * the views its groups show (the mounts) are drawn inside it. */
const IN_SETTINGS = new Set([MOUNTS_VIEW]);
const notPanel = (id: string) => id === WORKBENCH || id === SETTINGS || IN_SETTINGS.has(id);
const MirrorCtx = createContext<SurfaceMirror | undefined>(undefined);

/** "editor:resource://notes/docs/a.md#system.files/text-editor" -> "docs/a.md · text-editor" */
const TITLES: Record<string, [key: string, english: string]> = {
  [EXPLORER]: ["panel.explorer", "Explorer"],
  [PROPERTIES]: ["panel.properties", "Properties"],
  storages: ["panel.storages", "S3 Storages"],
};
const titleOf = (surfaceId: string, t: ReturnType<typeof useT>, client?: ClientStub) => {
  const known = TITLES[surfaceId];
  if (known) return t(...known);
  if (isExplorerId(surfaceId))
    return String(
      // biome-ignore lint/suspicious/noExplicitAny: a view object's data model is any JSON
      (client?.model(surfaceId) as any)?.labels?.title ??
        t("panel.explorerN", "Explorer {n}", { n: Number(surfaceId.slice(9)) }),
    );
  if (surfaceId.startsWith("panel-"))
    return t("panel.files", "Panel {n}", { n: Number(surfaceId.slice(6)) });
  // a file of another project than the default one ("notes") says which
  const m = surfaceId.match(/^editor:resource:\/\/([^/]+)\/([^#]+)(?:#.*\/(.*))?$/);
  return m
    ? `${m[2]}${m[1] !== "notes" ? ` · ${m[1]}` : ""}${m[3] ? ` · ${m[3]}` : ""}`
    : surfaceId;
};

/** A tab's icon: what the surface shows (an editor, its file's type). */
const ICONS: Record<string, string> = {
  [EXPLORER]: "files",
  [PROPERTIES]: "info",
  storages: "cloud",
  mounts: "hard-drive",
};
const iconOf = (surfaceId: string) =>
  ICONS[surfaceId] ??
  (isExplorerId(surfaceId)
    ? "folder-tree"
    : surfaceId.startsWith("panel-")
      ? "columns-2"
      : fileIconName(surfaceId.replace(/#.*$/, "")));

/** A panel's tab: DockView's default tab (its classes), with the surface's icon. */
function SurfaceTab({ api, params }: IDockviewPanelHeaderProps<{ surfaceId: string }>) {
  const [title, setTitle] = useState(api.title);
  useEffect(() => {
    const off = api.onDidTitleChange((e) => setTitle(e.title));
    return () => off.dispose();
  }, [api]);
  return (
    <div className="dv-default-tab gap-1.5" title={title}>
      <Icon name={iconOf(params.surfaceId)} className="size-3.5" />
      <span className="dv-default-tab-content">{title}</span>
      <button
        type="button"
        className="dv-default-tab-action"
        tabIndex={-1}
        aria-label="Close"
        onPointerDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.preventDefault();
          api.close();
        }}
      >
        <Icon name="x" plain className="size-3.5" />
      </button>
    </div>
  );
}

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

/** Calls `show` with each view the runtime brings to the front (the workbench's `focus`: an
 * editor opened again), from now on. */
function useFocus(client: ClientStub, show: (id: string) => void) {
  const latest = useRef(show);
  latest.current = show;
  useEffect(() => {
    let seen = Number(
      (client.model(WORKBENCH) as { focus?: { id: string; n: number } } | undefined)?.focus?.n ?? 0,
    );
    return client.onChange((id) => {
      const focus =
        id === WORKBENCH &&
        (client.model(WORKBENCH) as { focus?: { id: string; n: number } } | undefined)?.focus;
      if (!focus || focus.n <= seen) return;
      seen = focus.n;
      latest.current(String(focus.id));
    });
  }, [client]);
}

function Dock({ mirror, client }: { mirror: SurfaceMirror; client: ClientStub }) {
  const t = useT();
  const [api, setApi] = useState<DockviewApi>();
  const ids = useSurfaceIds(mirror);
  const [closing] = useState(() => new Set<string>());
  useFocus(client, (id) => api?.getPanel(id)?.api.setActive());

  // Panels follow the surfaces: one per surface, gone with it.
  useEffect(() => {
    if (!api) return;
    for (const id of ids) {
      if (api.getPanel(id)) continue;
      const editor = api.panels.find((p) => !isExplorerId(p.id) && p.id !== PROPERTIES);
      const explorer = api.getPanel(EXPLORER);
      // another explorer goes under the last one, in the explorers' column
      const lastExplorer = api.panels.filter((p) => isExplorerId(p.id)).pop();
      const position =
        id === EXPLORER
          ? editor && { referencePanel: editor.id, direction: "left" as const }
          : isExplorerId(id)
            ? lastExplorer
              ? { referencePanel: lastExplorer.id, direction: "below" as const }
              : editor && { referencePanel: editor.id, direction: "left" as const }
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
        title: titleOf(id, t, client),
        tabComponent: "surface",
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
  }, [api, ids, closing, t, client]);

  // A change of language retitles the panels.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `t` changes with the texts
  useEffect(() => {
    for (const panel of api?.panels ?? []) panel.api.setTitle(titleOf(panel.id, t, client));
  }, [api, useContext(PageTexts)]);
  // An explorer's title is its view's (it names its folder), known once its model arrives.
  useEffect(
    () =>
      client.onChange((id) => {
        if (isExplorerId(id)) api?.getPanel(id)?.api.setTitle(titleOf(id, t, client));
      }),
    [api, client, t],
  );

  // The panel in front, told to the runtime (File Properties shows its file).
  useEffect(() => {
    const off = api?.onDidActivePanelChange(({ panel }) => {
      if (panel && client.surface(WORKBENCH))
        runOn(client, WORKBENCH, "activate", { id: panel.id });
    });
    return () => off?.dispose();
  }, [api, client]);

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
      tabComponents={{ surface: SurfaceTab }}
      onReady={(e: DockviewReadyEvent) => setApi(e.api)}
    />
  );
}

/** Phones: one surface at a time; a new editor comes to the front. */
function Stack({ mirror, client }: { mirror: SurfaceMirror; client: ClientStub }) {
  const t = useT();
  const ids = useSurfaceIds(mirror);
  const [active, setActive] = useState(EXPLORER);
  useFocus(client, (id) => ids.includes(id) && setActive(id));
  const [seen, setSeen] = useState<string[]>([]);
  // the view on screen, told to the runtime (File Properties shows its file)
  useEffect(() => {
    if (client.surface(WORKBENCH)) runOn(client, WORKBENCH, "activate", { id: active });
  }, [active, client]);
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
        <Badge variant="secondary">
          {HOST === "browser" ? t("host.browser", "CellB in this tab") : t("host.server", "server")}
        </Badge>
        <Badge variant="secondary">{RUNTIME}</Badge>
      </span>
    </header>
  );
}

/** What only a page can do, as menu items: mount the storages this browser holds (a folder the
 * person picks is a user gesture), re-grant access to the picked folders after a reload. */
function usePageItems(): Record<string, PointMenuEntry[]> {
  const t = useT();
  return {
    file: [
      ...(pageStorages.local
        ? [
            {
              label: t("menu.mountLocal", "Mount a Local Folder…"),
              icon: "laptop",
              onSelect: () => void mountLocalFolder(),
            },
          ]
        : []),
      ...(pageStorages.opfs
        ? [
            {
              label: t("menu.mountBrowser", "Mount Browser Storage"),
              icon: "app-window",
              onSelect: () => void mountBrowserStorage(),
            },
          ]
        : []),
      ...(pageStorages.local
        ? [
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
        : []),
      {
        label: t("menu.lockVault", "Lock Vault"),
        icon: "lock",
        onSelect: () => pageVault.lock(),
      },
    ],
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
};

function App(props: AppProps) {
  return (
    <Preferences client={props.client}>
      <Shell {...props} />
    </Preferences>
  );
}

function Shell({ client, registry }: AppProps) {
  const mirror = useSurfaceMirror(client, { registry });
  const narrow = useNarrow();
  // For checks from outside (scripts/run.ts): what web_core refused is `pm.mirror.errors`.
  useEffect(
    () => void Object.assign((window as unknown as { pm: object }).pm, { mirror }),
    [mirror],
  );
  const items = usePageItems();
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
              <Stack mirror={mirror} client={client} />
            ) : (
              <Dock key={dockKey} mirror={mirror} client={client} />
            )
          ) : null}
          <VaultDialog />
        </div>
      </PageItems.Provider>
    </MirrorCtx.Provider>
  );
}

async function boot() {
  try {
    await rt("describe");
  } catch {
    const [owner] = RUNTIME.split("/");
    await rt("create", { id: RUNTIME, owner, application: APPLICATION });
    for (const [uri, text] of Object.entries(SEED)) await run(WriteFile, { uri, text });
  }
  // Attach (statewalker/statewalker-root#739): the snapshot names the fragments' client halves.
  // Each defines its components before the first surface arrives, and gives the adapters it
  // provides on this page's own Workspace, built with the same tokens as the runtime's.
  const link: RuntimeLink = { run: (command, args) => rt("run", command, args), content };
  const page = pageRegistry(link);
  const snapshot = (await rt("attach")) as AttachSnapshot;
  const halves: ClientHalf[] = [];
  for (const { id, module } of snapshot.clients) {
    const url = new URL(module, import.meta.url).href; // this module runs as build/app.js
    const half = (await import(/* @vite-ignore */ url)) as ClientModule;
    half.activate?.(page);
    halves.push({ id, contributes: half.contributes });
  }
  const attached = attachWorkspace(snapshot, link, halves);
  // what the runtime reports (another tab's write, an agent's): this page's memos recompute
  const changes: string[] = [];
  attached.workspace.onChange((uri) => changes.push(uri));
  // A closed socket (the runtime slept, the server restarted): connect again until it answers,
  // then recompute everything, since events of the gap are lost.
  const again = () => setTimeout(() => void events(true).catch(again), 1000);
  const events = async (reconnect = false) => {
    const port = await connect(RUNTIME, again, "events");
    port.addEventListener("message", (e) => {
      const event = JSON.parse(String(e.data));
      if (isRuntimeEvent(event)) attached.apply(event);
    });
    port.start?.();
    if (reconnect) attached.reset();
  };
  await events();
  Object.assign((window as unknown as { pm: object }).pm, {
    workspace: attached.workspace,
    changes,
  });
  const client = new ClientStub(`page-${Math.random().toString(36).slice(2, 8)}`);
  const attach = async () => {
    // A closed socket (the runtime slept, the server restarted): connect again, keeping the
    // surfaces; the hello names them and the hub resumes them.
    client.connect(await connect(RUNTIME, () => setTimeout(() => void attach(), 1000)));
  };
  await attach();
  // the storages this browser holds, served to the runtime wherever it runs
  await servePageStorages(RUNTIME);
  createRoot(document.getElementById("root") as HTMLElement).render(
    <App client={client} registry={page.registry} />,
  );
  await run(ShowWorkbench, {});
  await run(ShowExplorer, {});
  // apps/files' data in this browser (served at its origin), carried over once (files-app-data.ts)
  if (APPLICATION === "org.statewalker.app.files") {
    const opfs = pageStorages.opfs ? await navigator.storage.getDirectory() : undefined;
    await migrateFilesAppData({
      storage: localStorage,
      opfs: opfs as unknown as DirectoryLike | undefined,
      run: (command, args) => rt("run", command.id, args),
      taken: async () => {
        const { projects } = (await rt("describe")) as {
          projects: (string | { name: string; mountPoint?: string })[];
        };
        return projects.flatMap((p) =>
          typeof p === "string" ? [p] : [p.name, p.mountPoint ?? p.name],
        );
      },
    }).then(
      (report) => report && console.info("apps/files' data carried over:", report),
      (error) => console.error("apps/files' data not carried over:", error),
    );
  }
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
// Asset icons are files of the build, beside this module (build/app.js).
setAssetBase(new URL(".", import.meta.url));

Object.assign(window, {
  pm: {
    call,
    async connect(name: string, kind?: "runtime" | "events" | "storage") {
      const p = await connect(name, undefined, kind);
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
