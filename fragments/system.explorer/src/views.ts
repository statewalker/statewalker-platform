// The explorer's view objects, each shared by every connection (two tabs, a phone and an agent
// see the same tree, selection and panels, and any of them may act):
//
//   explorer, explorer-<n>  the main explorer (every project a root), and more explorers, each
//            rooted at a folder (params.root). fields: selected (a URI), expanded (open folders'
//            URIs), closed (closed roots: a root, a new project's too, shows open). data: total
//            (the rows of the whole tree), offset and rows (its first window, the same for
//            everyone: each root, then its open folders, flattened), the selected row's index,
//            the toolbar and context menu items.
//            actions: click {uri, kind}  a folder or root opens or closes, a file opens
//                     scroll {start, count} a connection's first scroll: opens its window
//                     run {command, uri}  a menu item, on that entry (not waited for)
//                     drop {from, to}     entries dragged onto a folder: asks Copy or Move
//            The whole tree is listed once and kept (State.trees) until something in the
//            workspace changes; a scroll only cuts another window out of it, so a folder of
//            100 000 files sends the page a hundred rows at a time.
//   <explorer>@<client>  one connection's window of an explorer (a connection view, seen only by
//            that connection, gone with it; statewalker/statewalker-root#909): two tabs scroll
//            the same explorer apart. field: window ({start, count}: the rows the page shows,
//            at most MAX_WINDOW). data: offset and rows (that window's), at (the tree or list
//            it was cut from: the window starts again at the top when it changes).
//            actions: scroll {start, count}
//   properties (one per workspace)  the selection of the view last used: name, kind, storage,
//            size, dates, MIME type, the editors that take it. actions: open, openWith {editor},
//            reveal; Copy Path is a CopyButton, the page copying the URI in the click
//   panel-<n>  a Midnight-Commander-style file panel: fields folder, sort, selection (several).
//            data: breadcrumb, rows (`..` first). actions: navigate, open, select, sort, run, drop
//
// None returns UI: the commands do the work (commands.ts), every action that may ask a dialog
// runs its command detached, so the dialog's answer (an action of the workbench object) is never
// queued behind it.
//
// Source: statewalker-platform apps/files fragments/system.files/client/ (explorer.tsx, tree-view.tsx,
// file-panel.tsx, panel.ts, properties.tsx, selection.ts). Simplified: the explorer selects one
// entry (a panel several); no keyboard navigation inside the tree.

import type { CommandScope, Mount as MountHandle, Workspace } from "@statewalker/core.kernel";
import {
  type CommandToken,
  commandToken,
  Settings,
  Views,
  viewType,
} from "@statewalker/core.kernel";
import { act, bind, column, row, text } from "@statewalker/core.kernel/a2ui";
import { connectionViewId, type View } from "@statewalker/core.kernel/views";
import {
  EditMount,
  EditorsFor,
  type FilesSpec,
  Mount,
  OpenResource,
  OpenWith,
  ProjectFiles,
  Unmount,
} from "@statewalker/system.files/api";
import { L10n, type Translate } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import type { FileInfo } from "@statewalker/webrun-files";
import { Drop, ID as EXPLORER, PROPERTIES_VIEW, Reveal } from "./api.js";
import { childUri, kindOf, locate, nameOf, parentUri, within } from "./paths.js";
import {
  EXPLORER_TYPE,
  EXPLORER_WINDOW_TYPE,
  MOUNTS_TYPE,
  PANEL_TYPE,
  PROPERTIES_TYPE,
  State,
} from "./state.js";

/** The window every connection gets first (the explorer's own rows), before its page says what
 * it shows. */
const WINDOW = { start: 0, count: 200 };
/** The most rows one window holds (a page asks for what it shows, and some around it). */
const MAX_WINDOW = 1000;

/** The window a `scroll` asks for, within the cap. */
const windowOf = (input: Record<string, unknown>) => ({
  start: Math.max(0, Math.floor(Number(input.start) || 0)),
  count: Math.max(1, Math.min(MAX_WINDOW, Math.floor(Number(input.count) || 0))),
});

/** The rows of `window` (at most MAX_WINDOW) cut from an explorer's whole tree, as the page gets
 * them, and where they start. */
function cut(t: Translate, all: Row[], explorer: View, window: { start: number; count: number }) {
  const selected: string = explorer.fields.selected ?? "";
  const selection = new Set<string>(explorer.fields.selection ?? []);
  const offset = Math.max(0, Math.min(Number(window.start) || 0, all.length - 1));
  const rows = all
    .slice(offset, offset + Math.min(MAX_WINDOW, Number(window.count) || WINDOW.count))
    .map(
      ({ size, lastModified, ...r }): ShownRow => ({
        ...r,
        selected: selection.has(r.uri),
        cursor: r.uri === selected,
        size: size === undefined ? "" : formatSize(t, size),
        modified: compactDate(t, lastModified),
      }),
    );
  return { offset, rows };
}

interface Row {
  uri: string;
  /** "up": the list mode's `..` (its uri is the folder above). */
  kind: "mount" | "directory" | "file" | "error" | "up";
  name: string;
  depth: number;
  icon: string;
  expanded: boolean;
  /** A root of this explorer (a project's, or the folder it is rooted at): open by default. */
  root: boolean;
  /** A root's mount point and storage, shown beside its name. */
  detail?: string;
  /** An error row of a folder this browser's page keeps (`page-local`): the folder's handle,
   * for the page's Grant Access button (access is asked again after a reload). */
  grant?: string;
  /** Its place in the whole tree (the page positions the row by it). */
  index: number;
  selected: boolean;
  /** A file's bytes and last change (ms); formatted for the window sent. */
  size?: number;
  lastModified?: number;
}

/** A row as the page gets it: size and date as short texts, and whether the cursor is on it. */
type ShownRow = Omit<Row, "size" | "lastModified"> & {
  size: string;
  modified: string;
  cursor: boolean;
};

export const describeStorage = ({ backend, root, handle, s3: bucket }: FilesSpec) => {
  const s3 = bucket as { bucket: string; prefix?: string; endpoint: string } | undefined;
  return s3
    ? `s3: ${s3.bucket}${s3.prefix ? `/${s3.prefix}` : ""} @ ${s3.endpoint}`
    : `${backend}${root || handle ? `: ${root ?? handle}` : ""}`;
};

const ICONS: Record<string, string> = {
  s3: "cloud",
  sqlite: "database",
  node: "server",
  local: "laptop",
  opfs: "app-window",
  "page-local": "laptop",
  "page-opfs": "app-window",
};
const projectUri = (p: MountHandle) => p.root;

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

/** A date as short as it can be: the time today, the day this year, else the short date. */
export const compactDate = (t: Translate, time?: number, now = Date.now()) => {
  if (!time) return "";
  const [d, n] = [new Date(time), new Date(now)];
  const options: Intl.DateTimeFormatOptions =
    d.toDateString() === n.toDateString()
      ? { timeStyle: "short" }
      : d.getFullYear() === n.getFullYear()
        ? { day: "numeric", month: "short" }
        : { dateStyle: "short" };
  return new Intl.DateTimeFormat(t.locale, options).format(d);
};

/** apps/files' icons by type (the page draws and colours them: `Icon` of @statewalker/ui.view.shadcn). */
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
    showHidden: (await settings.get(`${EXPLORER}/show-hidden`)) === true,
    foldersFirst: (await settings.get(`${EXPLORER}/folders-first`)) !== false,
  };
}

/** An explorer's roots: the folder it is rooted at, else every project's root. */
const rootsOf = (workspace: Workspace, object: View): string[] =>
  object.params.root ? [object.params.root] : workspace.mounts().map(projectUri);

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
    const project = at.resource.mount;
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
          ...(e.kind === "file" ? { size: e.size, lastModified: e.lastModified } : {}),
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
        ...grantOf(storage.spec),
      });
    }
  }
  return out;
}

const grantOf = (spec: FilesSpec) =>
  spec.backend === "page-local" && spec.handle ? { grant: spec.handle } : {};

/** The list mode's folder: `fields.folder` while it is a folder this explorer holds, else its
 * top ("": the main explorer's projects, else the folder it is rooted at). */
async function listFolder(workspace: Workspace, object: View): Promise<string> {
  const folder: string = object.fields.folder || "";
  const top = object.params.root ?? "";
  if (!folder || folder === top) return top;
  if (top && !within(folder, top)) return top;
  const at = (() => {
    try {
      return locate(workspace, folder);
    } catch {
      return undefined;
    }
  })();
  return at && (await kindOf(at).catch(() => undefined)) === "directory" ? at.uri : top;
}

/** The list mode's rows: `..` (but at the top), then the folder's entries; at the main
 * explorer's top, every project's root. */
async function listRows(workspace: Workspace, object: View): Promise<Row[]> {
  const folder = await listFolder(workspace, object);
  if (!folder) {
    const roots = await treeRows(workspace, {
      ...object,
      fields: { ...object.fields, closed: rootsOf(workspace, object) },
    });
    return roots.map((r) => ({ ...r, expanded: false }));
  }
  const { showHidden, foldersFirst } = await settingsOf(workspace);
  const out: Row[] = [];
  const push = (r: Omit<Row, "index" | "selected" | "depth" | "root" | "expanded">) =>
    out.push({ ...r, depth: 0, root: false, expanded: false, index: out.length, selected: false });
  const at = locate(workspace, folder);
  if (folder !== (object.params.root ?? ""))
    push({ uri: at.path === "/" ? "" : parentUri(folder), kind: "up", name: "..", icon: "folder" });
  try {
    const entries = [];
    for await (const e of at.files.list(at.path))
      if (showHidden || !e.name.startsWith(".")) entries.push(e);
    entries.sort(order(foldersFirst));
    for (const e of entries)
      push({
        uri: childUri(folder, e.name),
        kind: e.kind,
        name: e.name,
        icon: e.kind === "directory" ? "folder" : fileIcon(e.name),
        ...(e.kind === "file" ? { size: e.size, lastModified: e.lastModified } : {}),
      });
  } catch (e) {
    push({
      ...{ uri: `${folder}#error`, kind: "error", icon: "alert" },
      ...{ name: String((e as Error)?.message ?? e) },
      ...grantOf(at.resource.mount.require(ProjectFiles).spec),
    });
  }
  return out;
}

/** Where the breadcrumb points: the list's folder, else the folder of the tree's cursor. */
async function crumbBase(workspace: Workspace, object: View, rows: Row[]): Promise<string> {
  if (object.fields.mode === "list") return listFolder(workspace, object);
  const cursor = rows.find((r) => r.uri === object.fields.selected);
  if (!cursor) return object.params.root ?? "";
  return cursor.kind === "file" ? parentUri(cursor.uri) : cursor.uri;
}

interface Crumb {
  uri: string;
  label: string;
  /** The folders beside it (its own included), for the crumb's dropdown. */
  siblings: { uri: string; label: string }[];
}

/** The breadcrumb from the explorer's top to `base`: a crumb per folder, each with the folders
 * beside it (the projects beside a project's root, in the main explorer). */
async function crumbsOf(workspace: Workspace, object: View, base: string): Promise<Crumb[]> {
  const top = object.params.root ?? "";
  if (!base) return [];
  const { showHidden } = await settingsOf(workspace);
  const at = locate(workspace, base);
  const project = at.resource.mount;
  const projects = workspace.mounts().map((p) => ({ uri: p.root, label: p.title }));
  // the chain of folders, from the top down
  const chain: string[] = [];
  for (let uri = base; ; uri = parentUri(uri)) {
    chain.unshift(uri);
    if (uri === top || uri === project.root) break;
  }
  const folders = async (uri: string) => {
    const f = locate(workspace, uri);
    const out: { uri: string; label: string }[] = [];
    for await (const e of f.files.list(f.path))
      if (e.kind === "directory" && (showHidden || !e.name.startsWith(".")))
        out.push({ uri: childUri(uri, e.name), label: e.name });
    return out.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  };
  return Promise.all(
    chain.map(async (uri, i) => ({
      uri,
      label: uri === project.root ? project.title : nameOf(uri),
      siblings:
        i === 0 ? (top ? [] : projects) : await folders(chain[i - 1] as string).catch(() => []),
    })),
  );
}

/** The whole tree, from the cache while nothing it depends on changed. */
async function cachedTree(workspace: Workspace, object: View): Promise<Row[]> {
  const state = workspace.require(State);
  const { showHidden, foldersFirst } = await settingsOf(workspace);
  const key = JSON.stringify([
    state.generation,
    object.params.root,
    workspace.mounts().map((p) => p.name),
    object.fields.expanded,
    object.fields.closed,
    object.fields.mode,
    object.fields.mode === "list" ? object.fields.folder : "",
    showHidden,
    foldersFirst,
  ]);
  const cached = state.trees.get(object.id);
  if (cached?.key === key) return cached.rows as Row[];
  const rows =
    object.fields.mode === "list"
      ? await listRows(workspace, object)
      : await treeRows(workspace, object);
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

/** The cursor and the selection on `uri` alone. */
function select(object: View, uri: string) {
  object.fields.selected = uri;
  object.fields.selection = [uri];
  object.fields.anchor = uri;
}

/** The list enters `uri` ("" is the main explorer's top): the cursor on its first row. */
function enter(object: View, uri: string) {
  object.fields.folder = uri;
  object.fields.selected = "";
  object.fields.selection = [];
}

/** A tree's folder opens or closes (a root's state is kept in `closed`). */
function toggle(scope: CommandScope, object: View, uri: string) {
  const root = rootsOf(scope.workspace, object).includes(uri);
  const key = root ? "closed" : "expanded";
  const set = new Set<string>(object.fields[key] ?? []);
  if (!set.delete(uri)) set.add(uri);
  object.fields[key] = [...set];
}

/** This explorer is the view last used: commands take its selection, and File Properties shows
 * it once the action is done (the reload waits behind it). */
async function activate(scope: CommandScope, object: View) {
  const state = scope.workspace.require(State);
  state.lastView = object.id;
  state.active = object.id;
  const views = scope.workspace.require(Views);
  void views.reload(object.id).then(() => views.reload(PROPERTIES_VIEW));
}

const fromList = (v: unknown) =>
  (Array.isArray(v) ? v.map(String) : String(v ?? "").split("\n")).filter(Boolean);

export const views = () => [
  viewType({
    type: EXPLORER_TYPE,
    fields: ["selected", "selection", "anchor", "expanded", "closed", "mode", "folder"],
    data: ["rows", "total", "offset", "selectedIndex", "crumbs", "toolbar", "menu", "labels"],
    async load(object, { workspace }) {
      const l10n = workspace.require(L10n);
      const t = await l10n.translator(EXPLORER);
      object.fields.selected ??= "";
      object.fields.selection ??= [];
      object.fields.mode ??= "tree";
      const all = await cachedTree(workspace, object);
      const selected: string = object.fields.selected;
      object.data.total = all.length;
      // the first window, the same for every connection (a connection's own: EXPLORER_WINDOW_TYPE)
      Object.assign(object.data, cut(t, all, object, WINDOW));
      const row = all.find((r) => r.uri === selected);
      object.data.selectedIndex = row ? row.index : -1;
      if (object.fields.mode === "list") object.fields.folder = await listFolder(workspace, object);
      const crumbs: Crumb[] = await crumbsOf(
        workspace,
        object,
        await crumbBase(workspace, object, all),
      ).catch(() => []);
      // the list of the main explorer starts above the projects
      if (object.fields.mode === "list" && !object.params.root)
        crumbs.unshift({ uri: "", label: t("explorer.allProjects", "All projects"), siblings: [] });
      object.data.crumbs = crumbs;
      object.data.toolbar = await l10n.menus(workspace.registry.menus(`${EXPLORER}/title`));
      object.data.menu = await l10n.menus(workspace.registry.menus(`${EXPLORER}/context`));
      object.data.labels = {
        title: object.params.root
          ? t("explorer.titleAt", "Explorer: {folder}", { folder: nameOf(object.params.root) })
          : t("explorer.title", "Explorer"),
        empty: t("explorer.empty", "Nothing here"),
        tree: t("explorer.treeMode", "Tree"),
        list: t("explorer.listMode", "List"),
        more: t("explorer.more", "More actions"),
        breadcrumb: t("panel.breadcrumb", "Breadcrumb"),
        all: t("explorer.allProjects", "All projects"),
        grant: t("explorer.grant", "Grant Access"),
      };
    },
    // Any change of any resource may change the tree.
    watches: () => true,
    components: () => [
      column("root", ["head", "tree"]),
      row("head", ["head.title", "tools"], { justify: "spaceBetween" }),
      text("head.title", bind("/labels/title"), "h4"),
      // the toolbar's items, icons from the explorer's assets (core.workbench.view-shadcn/src/workbench.tsx `Toolbar`)
      { id: "tools", component: "Toolbar", menu: "toolbar" },
      // the breadcrumb, the mode switch and the window of rows, drawn by the page as a list as
      // tall as the whole tree (core.workbench.view-shadcn/src/files-components.tsx `FilesTree`), which sends the actions
      { id: "tree", component: "FilesTree" },
    ],
    actions: {
      /** A row clicked (or Enter on the cursor): a file opens; in the tree a folder opens or
       * closes, in the list it is entered (`..` goes up). */
      async click({ object, input, scope }) {
        const uri = String(input.uri);
        await activate(scope, object);
        if (input.kind === "up") return enter(object, uri);
        object.fields.selected = uri;
        object.fields.selection = [uri];
        object.fields.anchor = uri;
        if (input.kind === "file") detach(scope, OpenResource, { uri, reveal: false });
        else if (object.fields.mode === "list") enter(object, uri);
        else if (input.kind === "directory" || input.kind === "mount") toggle(scope, object, uri);
      },
      /** The cursor moves `by` rows (or to "first", "last"); `extend` (Shift) selects from the
       * anchor to it, else it selects only the row it lands on. */
      async move({ object, input, scope }) {
        await activate(scope, object);
        const all = (await cachedTree(scope.workspace, object)).filter((r) => r.kind !== "error");
        if (!all.length) return;
        const at = all.findIndex((r) => r.uri === object.fields.selected);
        const by = input.by;
        const to =
          by === "first"
            ? 0
            : by === "last"
              ? all.length - 1
              : Math.max(0, Math.min(all.length - 1, (at < 0 ? -1 : at) + (Number(by) || 0)));
        const uri = (all[to] as Row).uri;
        object.fields.selected = uri;
        if (input.extend) {
          const a = all.findIndex((r) => r.uri === object.fields.anchor);
          const [lo, hi] = [Math.min(a < 0 ? to : a, to), Math.max(a < 0 ? to : a, to)];
          object.fields.selection = all
            .slice(lo, hi + 1)
            .filter((r) => r.kind !== "up")
            .map((r) => r.uri);
        } else {
          object.fields.selection = all[to]?.kind === "up" ? [] : [uri];
          object.fields.anchor = uri;
        }
      },
      /** Right: in the tree a closed folder opens, an open one steps into its first entry; in
       * the list a folder is entered. */
      async right({ object, scope }) {
        await activate(scope, object);
        const all = await cachedTree(scope.workspace, object);
        const i = all.findIndex((r) => r.uri === object.fields.selected);
        const row = all[i];
        if (!row || !(row.kind === "directory" || row.kind === "mount" || row.kind === "up"))
          return;
        if (object.fields.mode === "list") return enter(object, row.uri);
        if (!row.expanded) return toggle(scope, object, row.uri);
        const child = all[i + 1];
        if (child && child.depth > row.depth && child.kind !== "error") select(object, child.uri);
      },
      /** Left: in the tree an open folder closes, else the cursor goes to the folder above; in
       * the list, the folder above is entered. */
      async left({ object, scope }) {
        await activate(scope, object);
        const all = await cachedTree(scope.workspace, object);
        if (object.fields.mode === "list") {
          const up = all.find((r) => r.kind === "up");
          if (up) enter(object, up.uri);
          return;
        }
        const row = all.find((r) => r.uri === object.fields.selected);
        if (!row) return;
        if ((row.kind === "directory" || row.kind === "mount") && row.expanded)
          return toggle(scope, object, row.uri);
        const parent = all.find((r) => r.uri === parentUri(row.uri));
        if (parent && !row.root) select(object, parent.uri);
      },
      /** Space (the cursor's row) or Ctrl+click (`uri`): in or out of the selection; the
       * cursor goes there. */
      async toggle({ object, input, scope }) {
        await activate(scope, object);
        const uri: string = input.uri ? String(input.uri) : object.fields.selected;
        object.fields.selected = uri;
        if (!uri) return;
        const set = new Set<string>(object.fields.selection);
        if (!set.delete(uri)) set.add(uri);
        object.fields.selection = [...set];
        object.fields.anchor = uri;
      },
      /** Selects `uris` (every row, without `..` and errors, when absent; none with []). */
      async select({ object, input, scope }) {
        await activate(scope, object);
        object.fields.selection = Array.isArray(input.uris)
          ? input.uris.map(String)
          : (await cachedTree(scope.workspace, object))
              .filter((r) => r.kind !== "up" && r.kind !== "error")
              .map((r) => r.uri);
      },
      /** A breadcrumb's folder: the list enters it; the tree opens down to it and selects it. */
      async go({ object, input, scope }) {
        await activate(scope, object);
        const uri = String(input.uri);
        if (object.fields.mode === "list") return enter(object, uri);
        const roots = rootsOf(scope.workspace, object);
        const root = roots.find((r) => within(uri, r));
        if (!root) return;
        const expanded = new Set<string>(object.fields.expanded ?? []);
        for (let up = uri; up.length > root.length; up = parentUri(up)) expanded.add(up);
        object.fields.expanded = [...expanded];
        object.fields.closed = (object.fields.closed ?? []).filter((c: string) => c !== root);
        select(object, uri);
      },
      /** "tree" or "list"; the list starts at the folder the breadcrumb shows. */
      async mode({ object, input, scope }) {
        const mode = input.mode === "list" ? "list" : "tree";
        if (mode === object.fields.mode) return;
        if (mode === "list")
          object.fields.folder = await crumbBase(
            scope.workspace,
            object,
            await cachedTree(scope.workspace, object),
          );
        object.fields.mode = mode;
      },
      /** A connection's first scroll: opens its own window (it runs the next ones there). */
      async scroll({ object, input, by, scope }) {
        const views = scope.workspace.require(Views);
        const id = connectionViewId(object.id, by);
        const window = windowOf(input);
        if (await views.get(id)) return views.update(id, { window });
        await views.open({ id, type: EXPLORER_WINDOW_TYPE, of: object.id, client: by, params: {} });
        await views.update(id, { window });
      },
      async run({ object, input, scope }) {
        await activate(scope, object);
        if (input.uri && !(object.fields.selection ?? []).includes(String(input.uri)))
          select(object, String(input.uri));
        runItem(scope, input);
      },
      async drop({ input, scope }) {
        detach(scope, Drop, { from: fromList(input.from), to: String(input.to) });
      },
    },
  }),

  // One connection's window of an explorer: the rows its page shows (a connection view).
  viewType({
    type: EXPLORER_WINDOW_TYPE,
    fields: ["window"],
    data: ["offset", "rows", "at"],
    async load(view, { workspace }) {
      view.fields.window ??= WINDOW;
      const explorer = view.of ? await workspace.require(Views).get(view.of) : undefined;
      if (!explorer) {
        Object.assign(view.data, { offset: 0, rows: [], at: "" });
        return;
      }
      // another folder of the list, or the other mode: the window starts at the top again
      const at = JSON.stringify([explorer.fields.mode, explorer.fields.folder ?? ""]);
      if (view.data.at !== undefined && view.data.at !== at) view.fields.window = WINDOW;
      view.data.at = at;
      const t = await workspace.require(L10n).translator(EXPLORER);
      const all = await cachedTree(workspace, explorer);
      Object.assign(view.data, cut(t, all, explorer, view.fields.window));
    },
    // reloaded after every change of its explorer, and of any resource (its rows may change)
    watches: () => true,
    components: () => [],
    actions: {
      async scroll({ object, input }) {
        object.fields.window = windowOf(input);
      },
    },
  }),

  // Every mount: its name, its mount point, its storage; edited, added and unmounted by the
  // page's table in the settings dialog (core.workbench.view-shadcn/src/files-components.tsx `MountsTable`), each through
  // its command (EditMount, Mount, Unmount), which agents call the same way.
  viewType({
    type: MOUNTS_TYPE,
    data: ["mounts", "backends", "labels"],
    async load(object, { workspace, runtime }) {
      const t = await workspace.require(L10n).translator(EXPLORER);
      object.data.mounts = workspace.mounts().map((p) => {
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
    async load(object, { workspace, runtime }) {
      const t = await workspace.require(L10n).translator(EXPLORER);
      const [uri] = await workspace.require(State).shown();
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
      const storage = at.resource.mount.require(ProjectFiles);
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
        // the files fragment knows the editors (each fragment declares its own)
        const { editors } = await runtime.run(EditorsFor, { uri: at.uri });
        const def = editors.find((e) => e.default);
        lines.push(
          t("properties.size", "Size: {size}", { size: formatSize(t, stats.size) }),
          t("properties.modified", "Modified: {date}", {
            date: formatDate(t, stats.lastModified),
          }),
          t("properties.type", "Type: {type}", { type: at.resource.mime }),
          t("properties.opensIn", "Opens in: {editor}", {
            editor: def ? def.name : t("properties.nothing", "nothing"),
          }),
        );
        object.data.isFile = true;
        object.data.editors = editors.map((e) => ({
          id: e.id,
          label: e.default
            ? t("properties.openWithDefault", "Open with {editor} (default)", { editor: e.name })
            : t("properties.openWith", "Open with {editor}", { editor: e.name }),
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
      // the page writes the clipboard in the click (a browser allows it only in a user gesture)
      {
        id: "b.copy",
        component: "CopyButton",
        text: bind("/uri"),
        label: bind("/labels/copyPath"),
      },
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
        folder = locate(workspace, folder.resource.mount.root);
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
      const project = folder.resource.mount;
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
      object.data.menu = await l10n.menus(workspace.registry.menus(`${EXPLORER}/context`));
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
