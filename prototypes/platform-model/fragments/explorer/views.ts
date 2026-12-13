// The explorer's view objects, each shared by every connection (two tabs, a phone and an agent
// see the same tree, selection and panels, and any of them may act):
//
//   explorer, explorer-<n>  the main explorer (every project a root), and more explorers, each
//            rooted at a folder (params.root). fields: selected (a URI), expanded (open folders'
//            URIs), closed (closed roots: a root, a new project's too, shows open), window
//            ({start, count}: the rows the page shows). data: total (the rows of the whole tree),
//            offset and rows (the window's: each root, then its open folders, flattened), the
//            selected row's index, the toolbar and context menu items, the upload target.
//            actions: click {uri, kind}  a folder or root opens or closes, a file opens
//                     scroll {start, count} the page shows another part of the tree
//                     run {command, uri}  a menu item, on that entry (not waited for)
//                     drop {from, to}     entries dragged onto a folder: asks Copy or Move
//            The whole tree is listed once and kept (State.trees) until something in the
//            workspace changes; a scroll only cuts another window out of it, so a folder of
//            100 000 files sends the page a hundred rows at a time.
//   properties (one per workspace)  the selection of the view last used: name, kind, storage,
//            size, dates, MIME type, the editors that take it. actions: open, openWith {editor},
//            copyPath, reveal
//   panel-<n>  a Midnight-Commander-style file panel: fields folder, sort, selection (several).
//            data: breadcrumb, rows (`..` first). actions: navigate, open, select, sort, run, drop
//
// None returns UI: the commands do the work (commands.ts), every action that may ask a dialog
// runs its command detached, so the dialog's answer (an action of the workbench object) is never
// queued behind it.
//
// Source: statewalker-platform apps/files fragments/files/client/ (explorer.tsx, tree-view.tsx,
// file-panel.tsx, panel.ts, properties.tsx, selection.ts). Simplified: the explorer selects one
// entry (a panel several); no keyboard navigation inside the tree.

import type { FileInfo } from "@statewalker/webrun-files";
import { act, bind, column, row, text } from "../../src/a2ui/messages.ts";
import type { CommandScope } from "../../src/model/fragment.ts";
import { viewType } from "../../src/model/fragment.ts";
import { Settings } from "../../src/model/runtime-api.ts";
import { type CommandToken, commandToken } from "../../src/model/tokens.ts";
import type { Project, Workspace } from "../../src/model/workspace.ts";
import type { View } from "../../src/views/runtime-views.ts";
import { type FilesSpec, ProjectFiles } from "../files/api.ts";
import { L10n, type Translate } from "../l10n/api.ts";
import { Workbench } from "../workbench/api.ts";
import {
  CopyPath,
  Drop,
  EditMount,
  EXPLORER,
  FILE_TRANSFER,
  type FileTransferProps,
  Mount,
  OpenResource,
  OpenWith,
  Reveal,
  Unmount,
} from "./api.ts";
import { defaultEditor, editorsOf } from "./commands.ts";
import { kindOf, locate, nameOf, parentUri } from "./ops.ts";
import { EXPLORER_TYPE, MOUNTS_TYPE, PANEL_TYPE, PROPERTIES_TYPE, State } from "./state.ts";

/** The window a new explorer sends, before the page says what it shows. */
const WINDOW = { start: 0, count: 200 };
/** The most rows one window holds (a page asks for what it shows, and some around it). */
const MAX_WINDOW = 1000;

interface Row {
  uri: string;
  kind: "mount" | "directory" | "file" | "error";
  name: string;
  depth: number;
  icon: string;
  expanded: boolean;
  /** A root of this explorer (a project's, or the folder it is rooted at): open by default. */
  root: boolean;
  /** A root's mount point and storage, shown beside its name. */
  detail?: string;
  /** Its place in the whole tree (the page positions the row by it). */
  index: number;
  selected: boolean;
}

export const describeStorage = ({ backend, root, handle, s3 }: FilesSpec) =>
  s3
    ? `s3: ${s3.bucket}${s3.prefix ? `/${s3.prefix}` : ""} @ ${s3.endpoint}`
    : `${backend}${root || handle ? `: ${root ?? handle}` : ""}`;

const ICONS: Record<string, string> = {
  s3: "cloud",
  sqlite: "database",
  node: "server",
  local: "laptop",
  opfs: "app-window",
  "page-local": "laptop",
  "page-opfs": "app-window",
};
const projectUri = (p: Project) => p.root;

/** "7 B", "1.2 KB", "3.4 MB", in the interface language ("1,2 Ko"). */
export const formatSize = (t: Translate, n: number) =>
  n < 1024
    ? t("size.B", "{n} B", { n })
    : n < 1048576
      ? t("size.KB", "{n} KB", { n: Math.round(n / 102.4) / 10 })
      : t("size.MB", "{n} MB", { n: Math.round(n / 104857.6) / 10 });

/** A date and time in the interface language's short form. */
const formatDate = (t: Translate, time?: number) =>
  time
    ? new Intl.DateTimeFormat(t.locale, { dateStyle: "short", timeStyle: "short" }).format(time)
    : "";

/** apps/files' icons by type (the page draws and colours them: web/ui/icons.tsx). */
const fileIcon = (name: string) => {
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
  if (ext === "md" || ext === "markdown") return "file-type";
  if (ext === "json") return "file-json";
  if (ext === "pdf") return "file-pdf";
  if (/^(png|jpe?g|gif|webp|svg|avif)$/.test(ext)) return "file-image";
  if (/^(ts|tsx|js|jsx|mjs|css|html|htm|xml|sh|py)$/.test(ext)) return "file-code";
  if (/^(txt|csv|log|ya?ml|toml|ini)$/.test(ext)) return "file-text";
  return "file";
};

/** Folders first (setting), then by name, numbers in order. */
const order = (foldersFirst: boolean) => (a: { kind: string; name: string }, b: typeof a) =>
  foldersFirst && a.kind !== b.kind
    ? a.kind === "directory"
      ? -1
      : 1
    : a.name.localeCompare(b.name, undefined, { numeric: true });

async function settingsOf(workspace: Workspace) {
  const settings = workspace.require(Settings);
  return {
    showHidden: (await settings.get(`${EXPLORER}/showHidden`)) === true,
    foldersFirst: (await settings.get(`${EXPLORER}/foldersFirst`)) !== false,
  };
}

/** An explorer's roots: the folder it is rooted at, else every project's root. */
const rootsOf = (workspace: Workspace, object: View): string[] =>
  object.params.root ? [object.params.root] : workspace.projects().map(projectUri);

/** The whole tree: each root, then its open folders' entries (not yet marked selected). */
async function treeRows(workspace: Workspace, object: View): Promise<Row[]> {
  const { showHidden, foldersFirst } = await settingsOf(workspace);
  const expanded = new Set<string>(object.fields.expanded ?? []);
  const closed = new Set<string>(object.fields.closed ?? []);
  const out: Row[] = [];
  const push = (r: Omit<Row, "index" | "selected">) =>
    out.push({ ...r, index: out.length, selected: false });
  for (const rootUri of rootsOf(workspace, object)) {
    const open = !closed.has(rootUri);
    let at: ReturnType<typeof locate>;
    try {
      at = locate(workspace, rootUri);
    } catch (e) {
      push({
        ...{ uri: `${rootUri}#error`, kind: "error", depth: 0, icon: "alert" },
        ...{ name: String((e as Error)?.message ?? e), expanded: false, root: false },
      });
      continue;
    }
    const project = at.resource.project;
    const isProject = at.path === "/";
    const storage = project.require(ProjectFiles);
    push({
      uri: rootUri,
      kind: isProject ? "mount" : "directory",
      name: isProject ? project.title : `${project.title}: ${at.resource.path}`,
      detail: `/${isProject ? project.mountPoint : `${project.mountPoint}/${at.resource.path}`} · ${describeStorage(storage.spec)}`,
      depth: 0,
      icon: isProject ? (ICONS[storage.spec.backend] ?? "folder") : "folder-open",
      expanded: open,
      root: true,
    });
    if (!open) continue;
    const base = projectUri(project);
    const walk = async (path: string, depth: number) => {
      const entries = [];
      for await (const e of storage.files.list(path))
        if (showHidden || !e.name.startsWith(".")) entries.push(e);
      entries.sort(order(foldersFirst));
      for (const e of entries) {
        const child = `${base}${e.path}`;
        const isOpen = e.kind === "directory" && expanded.has(child);
        push({
          uri: child,
          kind: e.kind,
          name: e.name,
          depth,
          icon: e.kind === "directory" ? (isOpen ? "folder-open" : "folder") : fileIcon(e.name),
          expanded: isOpen,
          root: false,
        });
        if (isOpen) await walk(e.path, depth + 1);
      }
    };
    try {
      await walk(at.path, 1);
    } catch (e) {
      // a local folder whose grant is gone, an S3 bucket that refuses the key, a page gone
      push({
        ...{ uri: `${rootUri}#error`, kind: "error", depth: 1, icon: "alert" },
        ...{ name: String((e as Error)?.message ?? e), expanded: false, root: false },
      });
    }
  }
  return out;
}

/** The whole tree, from the cache while nothing it depends on changed. */
async function cachedTree(workspace: Workspace, object: View): Promise<Row[]> {
  const state = workspace.require(State);
  const { showHidden, foldersFirst } = await settingsOf(workspace);
  const key = JSON.stringify([
    state.generation,
    object.params.root,
    workspace.projects().map((p) => p.name),
    object.fields.expanded,
    object.fields.closed,
    showHidden,
    foldersFirst,
  ]);
  const cached = state.trees.get(object.id);
  if (cached?.key === key) return cached.rows as Row[];
  const rows = await treeRows(workspace, object);
  state.trees.set(object.id, { key, rows });
  return rows;
}

/** Runs a command without waiting for it: a failure becomes an error notification. */
function detach<A>(scope: CommandScope, token: CommandToken<A, unknown>, args: A) {
  const workbench = scope.workspace.require(Workbench);
  void scope.runtime
    .run(token, args)
    .catch((e) => workbench.notify("error", String((e as Error)?.message ?? e)));
}

/** A menu item's command, on `uri` (a context menu's entry) when given. */
const runItem = (scope: CommandScope, input: Record<string, unknown>) =>
  detach(scope, commandToken<object, unknown>(String(input.command)), {
    ...((input.args as object) ?? {}),
    ...(input.uri ? { uri: String(input.uri) } : {}),
  });

const fromList = (v: unknown) =>
  (Array.isArray(v) ? v.map(String) : String(v ?? "").split("\n")).filter(Boolean);

export const views = () => [
  viewType({
    type: EXPLORER_TYPE,
    fields: ["selected", "expanded", "closed", "window"],
    data: ["rows", "total", "offset", "selectedIndex", "toolbar", "menu", "upload", "labels"],
    async load(object, { workspace }) {
      const l10n = workspace.require(L10n);
      const t = await l10n.translator(EXPLORER);
      object.fields.selected ??= "";
      object.fields.window ??= WINDOW;
      const all = await cachedTree(workspace, object);
      const selected: string = object.fields.selected;
      const { start, count } = object.fields.window as typeof WINDOW;
      const from = Math.max(0, Math.min(Number(start) || 0, all.length - 1));
      object.data.total = all.length;
      object.data.offset = from;
      object.data.rows = all
        .slice(from, from + Math.min(MAX_WINDOW, Number(count) || WINDOW.count))
        .map((r) => ({ ...r, selected: r.uri === selected }));
      const row = all.find((r) => r.uri === selected);
      object.data.selectedIndex = row ? row.index : -1;
      object.data.toolbar = await l10n.menus(workspace.registry.menus("explorer/title"));
      object.data.menu = await l10n.menus(workspace.registry.menus("explorer/context"));
      object.data.labels = {
        title: object.params.root
          ? t("explorer.titleAt", "Explorer: {folder}", { folder: nameOf(object.params.root) })
          : t("explorer.title", "Explorer"),
        empty: t("explorer.empty", "Nothing here"),
      };
      const first = rootsOf(workspace, object)[0];
      object.data.upload = {
        folder: !row ? (first ?? "") : row.kind === "file" ? parentUri(row.uri) : row.uri,
        selected: row?.kind === "file" ? row.uri : "",
        uploadLabel: t("transfer.upload", "Upload"),
        filesLabel: t("transfer.files", "Upload files"),
        downloadLabel: t("transfer.download", "Download"),
      } satisfies FileTransferProps;
    },
    // Any change of any resource may change the tree.
    watches: () => true,
    components: () => [
      column("root", ["head", "tree", "transfer"]),
      row("head", ["head.title", "tools"], { justify: "spaceBetween" }),
      text("head.title", bind("/labels/title"), "h4"),
      // the toolbar's items, icons from the explorer's assets (web/workbench.tsx `Toolbar`)
      { id: "tools", component: "Toolbar", menu: "toolbar" },
      // the window of rows, drawn by the page as a list as tall as the whole tree
      // (web/files-components.tsx `FilesTree`), which sends `click` and `scroll`
      { id: "tree", component: "FilesTree" },
      {
        id: "transfer",
        component: FILE_TRANSFER,
        folder: bind("/upload/folder"),
        selected: bind("/upload/selected"),
        uploadLabel: bind("/upload/uploadLabel"),
        filesLabel: bind("/upload/filesLabel"),
        downloadLabel: bind("/upload/downloadLabel"),
      },
    ],
    actions: {
      async click({ object, input, scope }) {
        const uri = String(input.uri);
        scope.workspace.require(State).lastView = object.id;
        object.fields.selected = uri;
        if (input.kind === "file") detach(scope, OpenResource, { uri, reveal: false });
        else if (input.kind === "directory" || input.kind === "mount") {
          const root = rootsOf(scope.workspace, object).includes(uri);
          const key = root ? "closed" : "expanded";
          const set = new Set<string>(object.fields[key] ?? []);
          if (!set.delete(uri)) set.add(uri);
          object.fields[key] = [...set];
        }
      },
      async scroll({ object, input }) {
        object.fields.window = {
          start: Math.max(0, Math.floor(Number(input.start) || 0)),
          count: Math.max(1, Math.min(MAX_WINDOW, Math.floor(Number(input.count) || 0))),
        };
      },
      async run({ object, input, scope }) {
        scope.workspace.require(State).lastView = object.id;
        if (input.uri) object.fields.selected = String(input.uri);
        runItem(scope, input);
      },
      async drop({ input, scope }) {
        detach(scope, Drop, { from: fromList(input.from), to: String(input.to) });
      },
    },
  }),

  // Every mount: its name, its mount point, its storage; edited, added and unmounted by the
  // page's table in the settings dialog (web/files-components.tsx `MountsTable`), each through
  // its command (EditMount, Mount, Unmount), which agents call the same way.
  viewType({
    type: MOUNTS_TYPE,
    data: ["mounts", "backends", "labels"],
    async load(object, { workspace, runtime }) {
      const t = await workspace.require(L10n).translator(EXPLORER);
      object.data.mounts = workspace.projects().map((p) => {
        const { spec } = p.require(ProjectFiles);
        return {
          name: p.name,
          title: p.title,
          mountPoint: p.mountPoint,
          storage: describeStorage(spec),
          icon: ICONS[spec.backend] ?? "folder",
        };
      });
      // what a new mount may be kept in, here (a page adds its own browser storages)
      object.data.backends = runtime
        .backends()
        .filter((b) => b === "sqlite" || b === "node" || b === "opfs");
      object.data.labels = {
        name: t("mounts.name", "Name"),
        mountPoint: t("mounts.mountPoint", "Mount point"),
        storage: t("mounts.storage", "Storage"),
        save: t("mounts.save", "Save"),
        unmount: t("mounts.unmount", "Unmount…"),
        add: t("mounts.add", "Add Mount"),
        root: t("mounts.root", "Folder or name in the storage"),
        backend: {
          sqlite: t("mounts.backend.sqlite", "Database (this runtime)"),
          node: t("mounts.backend.node", "A folder of the server"),
          opfs: t("mounts.backend.opfs", "The browser's private storage (in this tab)"),
          "page-opfs": t("mounts.backend.pageOpfs", "This browser's private storage"),
          "page-local": t("mounts.backend.pageLocal", "A folder of this computer…"),
        },
      };
    },
    components: () => [{ id: "root", component: "MountsTable" }],
    actions: {
      async save({ input, scope }) {
        detach(scope, EditMount, {
          name: String(input.name),
          title: String(input.title ?? ""),
          mountPoint: String(input.mountPoint ?? ""),
        });
      },
      async add({ input, scope }) {
        const str = (k: string) => (input[k] ? String(input[k]) : undefined);
        detach(scope, Mount, {
          name: String(input.name),
          backend: String(input.backend),
          ...(str("title") ? { title: str("title") } : {}),
          ...(str("mountPoint") ? { mountPoint: str("mountPoint") } : {}),
          ...(str("root") ? { root: str("root") } : {}),
          ...(str("handle") ? { handle: str("handle") } : {}),
        });
      },
      async unmount({ input, scope }) {
        detach(scope, Unmount, { name: String(input.name) });
      },
    },
  }),

  viewType({
    type: PROPERTIES_TYPE,
    data: ["uri", "title", "lines", "editors", "isFile", "labels"],
    async load(object, { workspace }) {
      const t = await workspace.require(L10n).translator(EXPLORER);
      const [uri] = await workspace.require(State).selection();
      object.data.uri = uri ?? "";
      object.data.editors = [];
      object.data.isFile = false;
      object.data.labels = {
        open: t("properties.open", "Open"),
        copyPath: t("properties.copyPath", "Copy Path"),
        reveal: t("properties.reveal", "Reveal"),
      };
      if (!uri) {
        object.data.title = t("properties.none", "Nothing selected");
        object.data.lines = [];
        return;
      }
      const at = locate(workspace, uri);
      const stats =
        at.path === "/"
          ? { kind: "directory" as const }
          : await at.files.stats(at.path).catch((e: Error) => {
              object.data.lines = [
                { text: t("properties.unavailable", "Unavailable: {error}", { error: e.message }) },
              ];
              return null;
            });
      if (stats === null) return;
      object.data.title = at.name;
      if (!stats) {
        object.data.lines = [{ text: t("properties.gone", "{uri} is gone", { uri }) }];
        return;
      }
      const storage = at.resource.project.require(ProjectFiles);
      const kind =
        at.path === "/"
          ? t("kind.project", "project")
          : stats.kind === "directory"
            ? t("kind.folder", "folder")
            : t("kind.file", "file");
      const lines = [
        t("properties.uri", "URI: {uri}", { uri: at.uri }),
        t("properties.kind", "Kind: {kind}", { kind }),
        t("properties.storage", "Storage: {storage}", { storage: describeStorage(storage.spec) }),
      ];
      if (stats.kind === "file") {
        const def = await defaultEditor(workspace, at.resource);
        lines.push(
          t("properties.size", "Size: {size}", { size: formatSize(t, stats.size) }),
          t("properties.modified", "Modified: {date}", {
            date: formatDate(t, stats.lastModified),
          }),
          t("properties.type", "Type: {type}", { type: at.resource.mime }),
          t("properties.opensIn", "Opens in: {editor}", {
            editor: def ?? t("properties.nothing", "nothing"),
          }),
        );
        object.data.isFile = true;
        object.data.editors = editorsOf(at.resource).map((e) => ({
          id: e.id,
          label:
            e.id === def
              ? t("properties.openWithDefault", "Open with {editor} (default)", { editor: e.id })
              : t("properties.openWith", "Open with {editor}", { editor: e.id }),
        }));
      }
      object.data.lines = lines.map((line) => ({ text: line }));
    },
    watches: () => true,
    components: () => [
      column("root", ["title", "lines", "buttons", "editors"]),
      text("title", bind("/title"), "h4"),
      { id: "lines", component: "Column", children: { componentId: "line", path: "/lines" } },
      text("line", bind("text"), "caption"),
      row("buttons", ["b.open", "b.copy", "b.reveal"]),
      ...act("b.open", bind("/labels/open"), "open", {}, "primary"),
      ...act("b.copy", bind("/labels/copyPath"), "copyPath"),
      ...act("b.reveal", bind("/labels/reveal"), "reveal"),
      { id: "editors", component: "Column", children: { componentId: "editor", path: "/editors" } },
      ...act("editor", bind("label"), "openWith", { editor: bind("id") }, "borderless"),
    ],
    actions: {
      async open({ object, scope }) {
        if (object.data.uri) detach(scope, OpenResource, { uri: object.data.uri });
      },
      async openWith({ object, input, scope }) {
        detach(scope, OpenWith, { uri: object.data.uri, editor: String(input.editor) });
      },
      async copyPath({ object, scope }) {
        detach(scope, CopyPath, { uri: object.data.uri });
      },
      async reveal({ object, scope }) {
        if (object.data.uri) detach(scope, Reveal, { uri: object.data.uri });
      },
    },
  }),

  viewType({
    type: PANEL_TYPE,
    fields: ["folder", "sort", "selection"],
    data: ["title", "crumbs", "rows", "status", "menu"],
    async load(object, { workspace }) {
      object.fields.folder ||= object.params.folder;
      object.fields.sort ??= { by: "name", desc: false };
      object.fields.selection ??= [];
      let folder = locate(workspace, object.fields.folder);
      if ((await kindOf(folder).catch(() => undefined)) !== "directory") {
        // gone (deleted, moved): back to its project's root
        folder = locate(workspace, folder.resource.project.root);
        object.fields.folder = folder.uri;
        object.fields.selection = [];
      }
      const { showHidden, foldersFirst } = await settingsOf(workspace);
      const l10n = workspace.require(L10n);
      const t = await l10n.translator(EXPLORER);
      const entries: FileInfo[] = [];
      for await (const e of folder.files.list(folder.path))
        if (showHidden || !e.name.startsWith(".")) entries.push(e);
      const { by, desc } = object.fields.sort as { by: string; desc: boolean };
      const key = (e: (typeof entries)[number]) =>
        by === "size"
          ? e.kind === "file"
            ? e.size
            : -1
          : by === "modified"
            ? e.kind === "file"
              ? e.lastModified
              : 0
            : by === "type"
              ? (e.name.split(".").pop() ?? "")
              : e.name;
      entries.sort((a, b) => {
        if (foldersFirst && a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
        const [x, y] = [key(a), key(b)];
        const c =
          typeof x === "number" && typeof y === "number"
            ? x - y
            : String(x).localeCompare(String(y), undefined, { numeric: true });
        return desc ? -c : c;
      });
      const live = new Set(
        entries.map(
          (e) => `${folder.uri}${e.path.slice(folder.path.length === 1 ? 0 : folder.path.length)}`,
        ),
      );
      object.fields.selection = (object.fields.selection as string[]).filter((u) => live.has(u));
      const selection = new Set(object.fields.selection);
      object.data.rows = [
        ...(folder.path === "/"
          ? []
          : [
              {
                uri: parentUri(folder.uri),
                name: "..",
                kind: "up",
                size: "",
                modified: "",
                type: "",
                selected: false,
              },
            ]),
        ...entries.map((e) => {
          const uri = `${folder.uri}/${e.name}`;
          return {
            uri,
            name: e.name,
            kind: e.kind,
            size: e.kind === "file" ? formatSize(t, e.size) : "",
            modified: e.kind === "file" ? formatDate(t, e.lastModified) : "",
            type: e.kind === "file" ? workspace.resource(uri).mime : t("kind.folder", "folder"),
            selected: selection.has(uri),
          };
        }),
      ];
      const segments = folder.resource.path ? folder.resource.path.split("/") : [];
      const project = folder.resource.project;
      object.data.crumbs = [
        { uri: project.root, label: project.title },
        ...segments.map((s, i) => ({
          uri: `${project.root}/${segments.slice(0, i + 1).join("/")}`,
          label: s,
        })),
      ];
      object.data.title = folder.uri;
      object.data.status = selection.size
        ? t("panel.selected", "{selected} of {count} selected", {
            selected: selection.size,
            count: entries.length,
          })
        : t("items", "{count} items", { count: entries.length });
      object.data.menu = await l10n.menus(workspace.registry.menus("explorer/context"));
    },
    watches: () => true,
    components: () => [{ id: "root", component: "FilePanel" }],
    actions: {
      async navigate({ object, input, scope }) {
        scope.workspace.require(State).lastView = object.id;
        const target = locate(scope.workspace, String(input.uri));
        if ((await kindOf(target)) !== "directory")
          throw new Error(
            (await scope.workspace.require(L10n).translator(EXPLORER))(
              "error.notFolder",
              "{uri} is not a folder",
              { uri: target.uri },
            ),
          );
        object.fields.folder = target.uri;
        object.fields.selection = [];
      },
      async open({ object, input, scope }) {
        scope.workspace.require(State).lastView = object.id;
        const uri = String(input.uri);
        if (input.kind === "file") detach(scope, OpenResource, { uri, reveal: false });
        else {
          object.fields.folder = uri;
          object.fields.selection = [];
        }
      },
      async select({ object, input, scope }) {
        scope.workspace.require(State).lastView = object.id;
        object.fields.selection = fromList(input.uris);
      },
      async sort({ object, input }) {
        const by = String(input.by);
        const { by: was, desc } = object.fields.sort ?? {};
        object.fields.sort = { by, desc: was === by ? !desc : false };
      },
      async run({ object, input, scope }) {
        scope.workspace.require(State).lastView = object.id;
        if (input.uri && !(object.fields.selection as string[]).includes(String(input.uri)))
          object.fields.selection = [String(input.uri)];
        runItem(scope, input);
      },
      async drop({ input, scope }) {
        detach(scope, Drop, { from: fromList(input.from), to: String(input.to) });
      },
    },
  }),
];
