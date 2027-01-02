// The explorer's view objects. The explorers, the panels and File Properties are a member's own
// (`params.user`), shared by every connection of theirs (two tabs, a phone and an agent of theirs see
// the same tree, selection and panels, and any of them may act); no other member's selection or open
// folders change under their hand. Those the runtime opens for no one are everybody's.
//
//   explorer, explorer-<n>  the main explorer (the whole tree of folders, tree.ts: each mount at its
//            mount point), and more explorers, each rooted at a folder (params.root). fields:
//            selected (a URI), expanded (open folders' URIs), closed (closed folders of the top: one
//            of them, a new mount too, shows open). data: total (the rows of the whole tree), offset
//            and rows (its first window, the same for everyone: the open folders, flattened), the
//            selected row's index, the toolbar and context menu items (the kinds of storage to mount
//            in a folder among them, `storageItems`). fields too: sort ({by, desc}: name or
//            modified), follow (selects the file of the editor in front).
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
//   properties (one per member)  the selection of the view last used: name, kind, storage,
//            size, dates, MIME type, the editors that take it. actions: open, openWith {editor},
//            reveal; Copy Path is a CopyButton, the page copying the URI in the click
//   panel-<n>  a Midnight-Commander-style file panel: fields folder, sort, selection (several), look
//            (rows with their details, or thumbnails).
//            data: breadcrumb, rows (`..` first; the panel goes up to the top of the tree). actions: navigate, open, select, sort, look, run, drop
//   pane-1, pane-2  the two file panes, side by side: params.folder, where a page starts from. action:
//            own {folder, sort, look}  opens the connection's own list
//   <pane>@<client>  one connection's list in a pane (a connection view): what a file panel has
//
// None returns UI: the commands do the work (commands.ts), every action that may ask a dialog
// runs its command detached, so the dialog's answer (an action of the workbench object) is never
// queued behind it.
//
// Source: statewalker-platform apps/files fragments/system.files/client/ (explorer.tsx, tree-view.tsx,
// file-panel.tsx, panel.ts, properties.tsx, selection.ts). Simplified: the explorer selects one
// entry (a panel several); no keyboard navigation inside the tree.

import type { Ctx, Mount } from "@statewalker/core.sdk";
import { type CommandToken, Projects, Settings, Views, viewType } from "@statewalker/core.sdk";
import { act, bind, column, row, text } from "@statewalker/core.sdk/a2ui";
import { connectionViewId, type View } from "@statewalker/core.sdk/views";
import {
  ConfigureMount,
  EditorsFor,
  FileInfoChanged,
  ListStorageTypes,
  MountStorage,
  OpenResource,
  OpenWith,
  Reconnect,
  Unmount,
} from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { noticeOf, Workbench } from "@statewalker/system.workbench/api";
import {
  CONTEXT_MENU,
  Drop,
  ID as EXPLORER,
  FilesRefreshed,
  Reveal,
  ShownChanged,
  TITLE_MENU,
} from "./api.js";
import { deskOf } from "./commands.js";
import { STORAGE_GROUP } from "./menus.js";
import { locate, nameOf } from "./paths.js";
import {
  EXPLORER_TYPE,
  EXPLORER_WINDOW_TYPE,
  FoldersListed,
  MOUNTS_TYPE,
  MountsChecked,
  PANE_TYPE,
  PANE_WINDOW_TYPE,
  PANEL_TYPE,
  PROPERTIES_TYPE,
  State,
  toggled,
} from "./state.js";
import {
  above,
  type Entry,
  explained,
  holds,
  isFolder,
  kindAt,
  type Listing,
  listTree,
  nearest,
  pathTo,
  silent,
  storageOf,
  TOP,
  titleOf,
} from "./tree.js";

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
async function cut(ctx: Ctx, all: Row[], window: { start: number; count: number }) {
  const locale = await ctx.get(L10n).locale();
  const offset = Math.max(0, Math.min(Number(window.start) || 0, all.length - 1));
  const rows = await Promise.all(
    all.slice(offset, offset + Math.min(MAX_WINDOW, Number(window.count) || WINDOW.count)).map(
      async ({ size, lastModified, ...r }): Promise<ShownRow> => ({
        ...r,
        size: size === undefined ? "" : await formatSize(ctx, size),
        modified: compactDate(locale, lastModified),
      }),
    ),
  );
  return { offset, rows };
}

/** Texts by name, each awaited (`ctx.t` answers a promise). */
async function texts<K extends string>(
  pending: Record<K, Promise<string>>,
): Promise<Record<K, string>> {
  const entries = await Promise.all(
    Object.entries<Promise<string>>(pending).map(async ([k, p]) => [k, await p] as const),
  );
  return Object.fromEntries(entries) as Record<K, string>;
}

interface Row {
  uri: string;
  /** "up": the list mode's `..` (its uri is the folder above). */
  kind: Entry["kind"] | "error" | "loading" | "up";
  name: string;
  depth: number;
  icon: string;
  expanded: boolean;
  /** A folder that is no entry of a storage (a mount, a folder that leads to one, the folder the
   * explorer is rooted at): never dragged nor renamed. */
  root: boolean;
  /** A mount's mount point and storage, shown beside its name. */
  detail?: string;
  /** An error row: the root of the mount that did not answer, to reconnect or configure it. */
  mount?: string;
  /** Its place in the whole tree (the page positions the row by it). */
  index: number;
  /** A file's bytes and last change (ms); formatted for the window sent. */
  size?: number;
  lastModified?: number;
}

/** A row as the page gets it: size and date as short texts. Which are selected and where the cursor
 * is are the explorer's fields: a click sends no rows. */
type ShownRow = Omit<Row, "size" | "lastModified"> & {
  size: string;
  modified: string;
};

const ARCHIVES = new Set(["zip", "7z", "rar", "tar", "gz", "tgz", "bz2", "xz"]);
const DRAWINGS = new Set(["dwg", "dxf"]);

/** A file's type as its properties tell it: its MIME type, else its kind by its name's extension. */
export async function typeOf(ctx: Ctx, name: string, mime: string): Promise<string> {
  if (mime !== "application/octet-stream") return mime;
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1) : "";
  if (!ext) return ctx.t("type.unknown", "unknown");
  const kind = ext.toUpperCase();
  if (ARCHIVES.has(ext.toLowerCase())) return ctx.t("type.archive", "{kind} archive", { kind });
  if (DRAWINGS.has(ext.toLowerCase())) return ctx.t("type.drawing", "{kind} drawing", { kind });
  return ctx.t("type.file", "{kind} file", { kind });
}

/** "7 B", "1.2 KB", "3.4 MB", in the interface language ("1,2 Ko"). */
export const formatSize = (ctx: Ctx, n: number) =>
  n < 1024
    ? ctx.t("size.B", "{n} B", { n })
    : n < 1048576
      ? ctx.t("size.KB", "{n} KB", { n: Math.round(n / 102.4) / 10 })
      : ctx.t("size.MB", "{n} MB", { n: Math.round(n / 104857.6) / 10 });

const dateFormats = new Map<string, Intl.DateTimeFormat>();
/** `time` in the interface language. A format is made once: making one takes far longer than
 * writing a date with it. */
function inLocale(locale: string, options: Intl.DateTimeFormatOptions, time: number | Date) {
  const key = JSON.stringify([locale, options]);
  let format = dateFormats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, options);
    dateFormats.set(key, format);
  }
  return format.format(time);
}

/** A date and time in the interface language's (`locale`) short form. */
const formatDate = (locale: string, time?: number) =>
  time ? inLocale(locale, { dateStyle: "short", timeStyle: "short" }, time) : "";

/** A date as short as it can be: the time today, the day this year, else the short date. */
export const compactDate = (locale: string, time?: number, now = Date.now()) => {
  if (!time) return "";
  const [d, n] = [new Date(time), new Date(now)];
  const options: Intl.DateTimeFormatOptions =
    d.toDateString() === n.toDateString()
      ? { timeStyle: "short" }
      : d.getFullYear() === n.getFullYear()
        ? { day: "numeric", month: "short" }
        : { dateStyle: "short" };
  return inLocale(locale, options, d);
};

/** apps/files' icons by type (the page draws and colours them: `Icon` of @statewalker/core.ui.view-shadcn). */
export const fileIcon = (name: string) => {
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
  if (ext === "md" || ext === "markdown") return "file-type";
  if (ext === "json") return "file-json";
  if (ext === "pdf") return "file-pdf";
  if (/^(docx?|docm|dotx?|dotm|odt|ott|rtf)$/.test(ext)) return "file-word";
  if (/^(xlsx?|xlsm|xltx?|xltm|ods|ots)$/.test(ext)) return "file-excel";
  if (/^(pptx?|pptm|potx?|potm|ppsx?|ppsm|odp|otp)$/.test(ext)) return "file-slides";
  if (ext === "csv" || ext === "tsv") return "file-spreadsheet";
  if (/^(png|jpe?g|gif|webp|svg|avif)$/.test(ext)) return "file-image";
  if (/^(ts|tsx|js|jsx|mjs|css|html|htm|xml|sh|py)$/.test(ext)) return "file-code";
  if (/^(txt|log|ya?ml|toml|ini)$/.test(ext)) return "file-text";
  return "file";
};

/** How an explorer sorts a folder's entries. */
interface Sort {
  by: "name" | "modified";
  desc: boolean;
}
const sortOf = (object: View): Sort => object.fields.sort ?? { by: "name", desc: false };

/** When a file last changed; a folder has no such date. */
const changedAt = (e: Entry) => (e.kind === "file" ? (e.lastModified ?? 0) : 0);

/** Folders first (setting), then by name (numbers in order) or by last change. */
const order =
  (foldersFirst: boolean, { by, desc }: Sort) =>
  (a: Entry, b: Entry) => {
    if (foldersFirst && isFolder(a.kind) !== isFolder(b.kind)) return isFolder(a.kind) ? -1 : 1;
    const names = a.name.localeCompare(b.name, undefined, { numeric: true });
    const changed = by === "modified" ? changedAt(a) - changedAt(b) : 0;
    return changed ? (desc ? -changed : changed) : by === "name" && desc ? -names : names;
  };

async function settingsOf(ctx: Ctx) {
  const settings = ctx.get(Settings);
  return {
    showHidden: (await settings.get(`${EXPLORER}/show-hidden`)) === true,
    foldersFirst: (await settings.get(`${EXPLORER}/folders-first`)) !== false,
  };
}

/** The folder an explorer starts at. */
const topOfView = (object: View): string => object.params.root ?? TOP;

/** `folder`'s entries as an explorer shows them; the top's in the mounts' order. */
async function shownIn(ctx: Ctx, object: View, folder: string) {
  const { showHidden, foldersFirst } = await settingsOf(ctx);
  const { entries, error, loading } = await listTree(ctx.workspace, folder, ctx.get(State).stored);
  const shown = entries.filter((e) => showHidden || !e.name.startsWith(".") || e.kind === "mount");
  if (folder !== TOP) shown.sort(order(foldersFirst, sortOf(object)));
  return {
    entries: shown,
    error: await inWords(ctx, error),
    loading: loading && (await ctx.t("explorer.loading", "Loading…")),
  };
}

/** A listing's error as a person reads it. */
const inWords = async (ctx: Ctx, error: Listing["error"]) =>
  error && { ...error, message: await explained(ctx, error.mount, error.message) };

type NewRow = Omit<Row, "index">;

/** An entry's row. */
async function rowOf(ctx: Ctx, e: Entry, depth: number, expanded: boolean): Promise<NewRow> {
  const storage = e.mount && (await storageOf(ctx, e.mount));
  return {
    uri: e.uri,
    kind: e.kind,
    name: e.name,
    depth,
    icon:
      storage?.icon ?? (e.kind === "file" ? fileIcon(e.name) : expanded ? "folder-open" : "folder"),
    expanded,
    root: e.kind === "mount" || e.kind === "virtual",
    ...(e.mount && storage ? { detail: `/${e.mount.mountPoint} · ${storage.text}` } : {}),
    ...(e.kind === "file" ? { size: e.size, lastModified: e.lastModified } : {}),
  };
}

/** The row under a folder whose storage does not answer (a local folder whose grant is gone, an S3
 * bucket that refuses the key, a page gone). */
const errorRow = (folder: string, error: { message: string; mount: Mount }, depth: number) =>
  ({
    ...{ uri: `${folder}#error`, kind: "error", name: error.message, icon: "alert" },
    ...{ depth, expanded: false, root: false, mount: error.mount.root },
  }) satisfies NewRow;

/** The row under a folder that its storage has not listed yet. */
const loadingRow = (folder: string, text: string, depth: number) =>
  ({
    ...{ uri: `${folder}#loading`, kind: "loading", name: text, icon: "refresh-cw" },
    ...{ depth, expanded: false, root: false },
  }) satisfies NewRow;

/** A row that says something of its folder, and is no entry of it. */
const isNote = (row: Row) => row.kind === "error" || row.kind === "loading";

/** The whole tree: the open folders' entries. */
async function treeRows(ctx: Ctx, object: View): Promise<Row[]> {
  const { workspace } = ctx;
  const top = topOfView(object);
  const out: Row[] = [];
  const push = (r: NewRow) => out.push({ ...r, index: out.length });
  const isOpen = toggled(object);
  const walk = async (folder: string, depth: number) => {
    const { entries, error, loading } = await shownIn(ctx, object, folder);
    if (error) push(errorRow(folder, error, depth));
    if (loading) push(loadingRow(folder, loading, depth));
    for (const e of entries) {
      const open = isFolder(e.kind) && isOpen(e.uri);
      push(await rowOf(ctx, e, depth, open));
      if (open) await walk(e.uri, depth + 1);
    }
  };
  if (top === TOP) {
    await walk(TOP, 0);
    return out;
  }
  const open = isOpen(top);
  const mount = workspace.mounts().find((m) => m.root === top);
  let name = titleOf(workspace, top);
  try {
    const { resource } = locate(workspace, top);
    if (resource.path) name = `${resource.mount.title}: ${resource.path}`;
  } catch {
    // a folder that leads to a mount, or gone: its name alone
  }
  push({
    ...(await rowOf(
      ctx,
      { uri: top, name, kind: mount ? "mount" : "directory", ...(mount ? { mount } : {}) },
      0,
      open,
    )),
    root: true,
  });
  if (open) await walk(top, 1);
  return out;
}

/** The list mode's folder: `fields.folder` while it is a folder this explorer holds, else its
 * top. */
async function listFolder({ workspace }: Ctx, object: View): Promise<string> {
  const top = topOfView(object);
  const folder: string = object.fields.folder || top;
  return holds(top, folder) && isFolder(await kindAt(workspace, folder)) ? folder : top;
}

/** The list mode's rows: `..` (but at the top), then the folder's entries. */
async function listRows(ctx: Ctx, object: View): Promise<Row[]> {
  const folder = await listFolder(ctx, object);
  const out: Row[] = [];
  const push = (r: NewRow) => out.push({ ...r, index: out.length });
  if (folder !== topOfView(object))
    push({
      ...{ uri: above(folder), kind: "up", name: "..", icon: "folder" },
      ...{ depth: 0, expanded: false, root: false },
    });
  const { entries, error, loading } = await shownIn(ctx, object, folder);
  if (error) push(errorRow(folder, error, 0));
  if (loading) push(loadingRow(folder, loading, 0));
  for (const e of entries) push(await rowOf(ctx, e, 0, false));
  return out;
}

/** Where the breadcrumb points: the list's folder, else the folder of the tree's cursor. */
async function crumbBase(ctx: Ctx, object: View, rows: Row[]): Promise<string> {
  if (object.fields.mode === "list") return listFolder(ctx, object);
  const cursor = rows.find((r) => r.uri === object.fields.selected);
  if (!cursor) return topOfView(object);
  return cursor.kind === "file" ? above(cursor.uri) : cursor.uri;
}

interface Crumb {
  uri: string;
  label: string;
  /** The folders beside it (its own included), for the crumb's dropdown. */
  siblings: { uri: string; label: string }[];
}

/** The breadcrumb from the explorer's top to `base`: a crumb per folder, each with the folders
 * beside it. */
async function crumbsOf(ctx: Ctx, object: View, base: string): Promise<Crumb[]> {
  const { workspace } = ctx;
  const top = topOfView(object);
  const { showHidden } = await settingsOf(ctx);
  const folders = async (uri: string) => {
    const { entries } = await listTree(workspace, uri, ctx.get(State).stored);
    const out = entries
      .filter((e) => isFolder(e.kind) && (showHidden || !e.name.startsWith(".")))
      .map((e) => ({ uri: e.uri, label: e.name }));
    return uri === TOP
      ? out
      : out.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  };
  const crumb = async (uri: string, siblings: boolean): Promise<Crumb> => ({
    uri,
    label: titleOf(workspace, uri),
    siblings: siblings ? await folders(above(uri)) : [],
  });
  return Promise.all([
    ...(top === TOP ? [] : [crumb(top, false)]),
    ...pathTo(top, base).map((uri) => crumb(uri, true)),
  ]);
}

/** The whole tree, from the cache while nothing it depends on changed. */
async function cachedTree(ctx: Ctx, object: View): Promise<Row[]> {
  const { workspace } = ctx;
  const state = ctx.get(State);
  const { showHidden, foldersFirst } = await settingsOf(ctx);
  const key = JSON.stringify([
    state.generation,
    state.listed,
    object.params.root,
    workspace.mounts().map((m) => [m.name, m.mountPoint, m.title]),
    object.fields.expanded,
    object.fields.closed,
    object.fields.mode,
    object.fields.mode === "list" ? object.fields.folder : "",
    showHidden,
    foldersFirst,
    object.fields.sort,
  ]);
  const cached = state.trees.get(object.id);
  if (cached?.key === key) return cached.rows as Row[];
  const rows =
    object.fields.mode === "list" ? await listRows(ctx, object) : await treeRows(ctx, object);
  state.trees.set(object.id, { key, rows });
  return rows;
}

/** What a panel's folder holds, kept while nothing in the workspace changes. */
async function listing(ctx: Ctx, panel: string, folder: string) {
  const state = ctx.get(State);
  const mounts = ctx.workspace.mounts().map((m) => [m.name, m.mountPoint, m.title]);
  const key = JSON.stringify([state.generation, folder, mounts]);
  const kept = state.listings.get(panel);
  if (kept?.key === key) return kept.listing;
  const { entries, error } = await listTree(ctx.workspace, folder, ctx.get(State).stored, true);
  const listing = { entries, error: await inWords(ctx, error) };
  state.listings.set(panel, { key, listing });
  return listing;
}

/** The menus of an entry: the items contributed, and one for each kind of storage that can be
 * mounted in a folder (a submenu; the page's Mount buttons list the same items). */
async function menusOf(ctx: Ctx) {
  const l10n = ctx.get(L10n);
  const { registry } = ctx.workspace;
  const { types } = await ctx.runtime.run(ListStorageTypes, {});
  const storages = types.map(({ id, title, icon }) => ({
    ...{ menu: CONTEXT_MENU, command: MountStorage.id, title, icon },
    ...{ group: STORAGE_GROUP, when: ["directory", "mount", "virtual"], args: { type: id } },
  }));
  return {
    menu: [...(await l10n.menus(registry.menus(CONTEXT_MENU))), ...storages],
    menuGroups: await l10n.menuGroups(registry.menuGroups(CONTEXT_MENU)),
  };
}

/** What the buttons on a mount and on a folder say. */
const mountLabels = (ctx: Ctx) => ({
  mount: ctx.t("mounts.mount", "Mount storage here"),
  reconnect: ctx.t("mounts.reconnect", "Reconnect"),
  configure: ctx.t("mounts.configure", "Configure…"),
});

/** Runs a command without waiting for it: a failure becomes an error notification. */
function detach<A>(ctx: Ctx, token: CommandToken<A, unknown>, args: A, page?: unknown) {
  const workbench = ctx.get(Workbench);
  const user = ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }).user : undefined;
  void ctx.runtime
    .run(token, args)
    .then((output) => workbench.focusOutput(output, { user, page }))
    .catch((e) => {
      const { message, actions } = noticeOf(e);
      workbench.notify("error", message, { ...(user && { user }), ...(actions && { actions }) });
    });
}

/** A menu item's command, on `uri` (a context menu's entry) when given; the view it shows comes
 * to the front on the page that ran it (`page`). One that takes several entries takes all of
 * `selection`, where `uri` is one of them: what is marked is what it is for. */
const runItem = (ctx: Ctx, input: Record<string, unknown>, selection: string[] = []) => {
  const { properties } = (ctx.workspace.registry.command(String(input.command))?.input ?? {}) as {
    properties?: object;
  };
  const several =
    selection.length > 1 && selection.includes(String(input.uri)) && "uris" in (properties ?? {});
  detach(
    ctx,
    { kind: "command", id: String(input.command) } as CommandToken<object, unknown>,
    {
      ...((input.args as object) ?? {}),
      ...(input.uri ? { uri: String(input.uri) } : {}),
      ...(several ? { uris: selection } : {}),
    },
    input.page,
  );
};

/** Opens the folders down to `uri`. */
function openTo(object: View, uri: string) {
  const top = topOfView(object);
  const open = toggled(object);
  for (const at of [...(top === TOP ? [] : [top]), ...pathTo(top, uri)])
    if (!open(at)) open(at, true);
}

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

/** A tree's folder opens or closes. */
function toggle(object: View, uri: string) {
  toggled(object)(uri, true);
}

/** A folder clicked in a project makes it the one its member works in, as a file of it does: what
 * they open next (its scripts, its preview) is of it. A folder of no project changes nothing. */
async function workOn(ctx: Ctx, uri: string) {
  if (!ctx.caller || !uri || !ctx.workspace.registry.has(Projects.id)) return;
  const project = await ctx
    .get(Projects)
    .of(uri, { caller: ctx.caller })
    .catch(() => undefined);
  const { user } = ctx.runtime.principal({ caller: ctx.caller });
  if (project) ctx.get(Workbench).workOn(project.uri, user ?? "");
}

/** This explorer is the view last used: commands take its selection, and File Properties shows
 * it once the action is done: the action's own object reloads behind it, and only then is the
 * change announced (an action works on a copy of the object, written back when it ends). */
async function activate(ctx: Ctx, object: View) {
  const desk = deskOf(ctx);
  desk.lastView = object.id;
  desk.active = object.id;
  void ctx
    .get(Views)
    .reload(object.id)
    .then(() => ctx.workspace.publish(ShownChanged, { view: object.id }));
}

const fromList = (v: unknown) =>
  (Array.isArray(v) ? v.map(String) : String(v ?? "").split("\n")).filter(Boolean);

/** What a view that lists one folder is, with a selection of several: a file panel, shared by every
 * connection, and a connection's own list of a file pane. */
const folderList = {
  on: [FilesRefreshed, FileInfoChanged],
  fields: ["folder", "sort", "selection", "look"],
  data: [
    "title",
    "crumbs",
    "rows",
    "folderKind",
    "error",
    "status",
    "menu",
    "menuGroups",
    "info",
    "labels",
  ],
  async load(object, ctx) {
    const { workspace } = ctx;
    object.fields.folder ??= object.params.folder;
    object.fields.sort ??= { by: "name", desc: false };
    object.fields.selection ??= [];
    const { look } = object.fields;
    // gone (deleted, moved): the nearest folder above it
    const folder = await nearest(workspace, object.fields.folder);
    if (folder !== object.fields.folder) {
      object.fields.folder = folder;
      object.fields.selection = [];
    }
    const { showHidden, foldersFirst } = await settingsOf(ctx);
    const l10n = ctx.get(L10n);
    const locale = await l10n.locale();
    const listed = await listing(ctx, object.of ?? object.id, folder);
    const entries = listed.entries.filter((e) => showHidden || !e.name.startsWith("."));
    object.data.error = listed.error
      ? { message: listed.error.message, mount: listed.error.mount.root }
      : null;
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
      if (foldersFirst && isFolder(a.kind) !== isFolder(b.kind)) return isFolder(a.kind) ? -1 : 1;
      const [x, y] = [key(a) ?? 0, key(b) ?? 0];
      const c =
        typeof x === "number" && typeof y === "number"
          ? x - y
          : String(x).localeCompare(String(y), undefined, { numeric: true });
      return desc ? -c : c;
    });
    const live = new Set(entries.map((e) => e.uri));
    object.fields.selection = (object.fields.selection as string[]).filter((u) => live.has(u));
    const selection = new Set(object.fields.selection);
    const folderKind = await ctx.t("kind.folder", "folder");
    object.data.rows = [
      ...(folder === TOP
        ? []
        : [
            {
              uri: above(folder),
              name: "..",
              kind: "up",
              size: "",
              modified: "",
              type: "",
              selected: false,
            },
          ]),
      ...(await Promise.all(
        entries.map(async (e) => {
          const { uri } = e;
          const storage = e.mount && (await storageOf(ctx, e.mount));
          return {
            uri,
            name: e.name,
            kind: e.kind,
            ...(storage ? { icon: storage.icon } : {}),
            // (not known yet: a slow disk)
            size: e.size === undefined ? "" : await formatSize(ctx, e.size),
            modified: e.kind === "file" ? formatDate(locale, e.lastModified) : "",
            // which version it is, for the thumbnail a page keeps of it
            ...(look === "thumbnails" && e.kind === "file" && e.size !== undefined
              ? { rev: `${e.size}-${e.lastModified}` }
              : {}),
            type: e.kind === "file" ? workspace.resource(uri).mime : (storage?.text ?? folderKind),
            selected: selection.has(uri),
          };
        }),
      )),
    ];
    object.data.crumbs = [
      { uri: TOP, label: await ctx.t("explorer.allProjects", "All folders") },
      ...pathTo(TOP, folder).map((uri) => ({ uri, label: titleOf(workspace, uri) })),
    ];
    object.data.title = folder || (await ctx.t("explorer.allProjects", "All folders"));
    object.data.folderKind = await kindAt(workspace, folder);
    object.data.labels = await texts({
      options: ctx.t("explorer.options", "More options"),
      details: ctx.t("panel.details", "Details"),
      thumbnails: ctx.t("panel.thumbnails", "Thumbnails"),
      ...mountLabels(ctx),
    });
    object.data.status = selection.size
      ? await ctx.t("panel.selected", "{selected} of {count} selected", {
          selected: selection.size,
          count: entries.length,
        })
      : await ctx.t("items", "{count} items", { count: entries.length });
    Object.assign(object.data, await menusOf(ctx));
    object.data.info = ctx.get(State).info;
  },
  watches: () => true,
  readerActions: [
    ...["use", "navigate", "open", "select", "toggle", "sort", "look", "run", "drop"],
  ],
  actions: {
    /** The person works in it: the files commands act on its selection. */
    async use({ object, ctx }) {
      deskOf(ctx).use(object.id);
    },
    async navigate({ object, input, ctx }) {
      deskOf(ctx).lastView = object.id;
      const uri = String(input.uri);
      if (!isFolder(await kindAt(ctx.workspace, uri)))
        throw new Error(await ctx.t("error.notFolder", "{uri} is not a folder", { uri }));
      object.fields.folder = uri;
      object.fields.selection = [];
    },
    async open({ object, input, ctx }) {
      deskOf(ctx).lastView = object.id;
      const uri = String(input.uri);
      if (input.kind === "file") detach(ctx, OpenResource, { uri, reveal: false });
      else {
        object.fields.folder = uri;
        object.fields.selection = [];
      }
    },
    async select({ object, input, ctx }) {
      deskOf(ctx).lastView = object.id;
      object.fields.selection = fromList(input.uris);
    },
    /** Ctrl+click: in or out of the selection, as it is here. The page may not have heard of the
     * click before yet. */
    async toggle({ object, input, ctx }) {
      deskOf(ctx).lastView = object.id;
      const uri = String(input.uri);
      const set = new Set<string>(object.fields.selection);
      if (!set.delete(uri)) set.add(uri);
      object.fields.selection = [...set];
    },
    async sort({ object, input }) {
      const by = String(input.by);
      const { by: was, desc } = object.fields.sort ?? {};
      object.fields.sort = { by, desc: was === by ? !desc : false };
    },
    /** Rows with their details, or thumbnails. */
    async look({ object, input }) {
      object.fields.look = input.look === "thumbnails" ? "thumbnails" : "details";
    },
    async run({ object, input, ctx }) {
      deskOf(ctx).lastView = object.id;
      if (input.uri && !(object.fields.selection as string[]).includes(String(input.uri)))
        object.fields.selection = [String(input.uri)];
      runItem(ctx, input, object.fields.selection as string[]);
    },
    async drop({ input, ctx }) {
      detach(ctx, Drop, { from: fromList(input.from), to: String(input.to) });
    },
  },
} satisfies Omit<Parameters<typeof viewType>[0], "type" | "components">;

export const views = () => [
  viewType({
    type: EXPLORER_TYPE,
    title: "Explorer",
    icon: "files",
    // Refresh lists the files again (any change of any resource reloads it too: `watches`)
    // (and what other fragments know about files changed: the page asks again, `info`)
    on: [FilesRefreshed, FileInfoChanged, FoldersListed],
    fields: [
      "selected",
      "selection",
      "anchor",
      "expanded",
      "closed",
      "mode",
      "folder",
      "sort",
      "follow",
    ],
    data: [
      "root",
      "rows",
      "total",
      "offset",
      "selectedIndex",
      "crumbs",
      "toolbar",
      "toolbarGroups",
      "menu",
      "menuGroups",
      "labels",
      "info",
    ],
    async load(object, ctx) {
      const { workspace } = ctx;
      const l10n = ctx.get(L10n);
      object.fields.selected ??= "";
      object.fields.selection ??= [];
      object.fields.mode ??= "tree";
      const all = await cachedTree(ctx, object);
      const selected: string = object.fields.selected;
      object.data.total = all.length;
      object.data.root = topOfView(object);
      // the first window, the same for every connection (a connection's own: EXPLORER_WINDOW_TYPE)
      Object.assign(object.data, await cut(ctx, all, WINDOW));
      const row = all.find((r) => r.uri === selected);
      object.data.selectedIndex = row ? row.index : -1;
      if (object.fields.mode === "list") object.fields.folder = await listFolder(ctx, object);
      const crumbs: Crumb[] = await crumbsOf(ctx, object, await crumbBase(ctx, object, all)).catch(
        () => [],
      );
      // the list of the main explorer starts above the projects
      if (object.fields.mode === "list" && !object.params.root)
        crumbs.unshift({
          uri: "",
          label: await ctx.t("explorer.allProjects", "All folders"),
          siblings: [],
        });
      object.data.crumbs = crumbs;
      object.data.info = ctx.get(State).info;
      object.data.toolbar = await l10n.menus(workspace.registry.menus(TITLE_MENU));
      object.data.toolbarGroups = await l10n.menuGroups(workspace.registry.menuGroups(TITLE_MENU));
      Object.assign(object.data, await menusOf(ctx));
      object.data.labels = await texts({
        title: object.params.root
          ? ctx.t("explorer.titleAt", "Explorer: {folder}", { folder: nameOf(object.params.root) })
          : ctx.t("explorer.title", "Explorer"),
        empty: ctx.t("explorer.empty", "Nothing here"),
        tree: ctx.t("explorer.treeMode", "Tree"),
        list: ctx.t("explorer.listMode", "List"),
        more: ctx.t("explorer.more", "More actions"),
        breadcrumb: ctx.t("panel.breadcrumb", "Breadcrumb"),
        all: ctx.t("explorer.allProjects", "All folders"),
        ...mountLabels(ctx),
        options: ctx.t("explorer.options", "More options"),
        sort: ctx.t("explorer.sort", "Sort"),
        nameAsc: ctx.t("explorer.sort.nameAsc", "File name (A to Z)"),
        nameDesc: ctx.t("explorer.sort.nameDesc", "File name (Z to A)"),
        modifiedDesc: ctx.t("explorer.sort.modifiedDesc", "Changed (new to old)"),
        modifiedAsc: ctx.t("explorer.sort.modifiedAsc", "Changed (old to new)"),
        follow: ctx.t("explorer.follow", "Follow the open file"),
      });
    },
    // Any change of any resource may change the tree.
    watches: () => true,
    // it shows files; what its menus run asks for the caller's own access
    readerActions: [
      ...["click", "move", "right", "left", "toggle", "select", "go", "mode", "sort", "follow"],
      ...["scroll", "run", "drop"],
    ],
    components: () => [
      // the row of tools, the list's breadcrumb and the window of rows, drawn by the page as a
      // list as tall as the whole tree (client/files-components.tsx `FilesTree`), which sends the
      // actions
      { id: "root", component: "FilesTree" },
    ],
    actions: {
      /** A row clicked (or Enter on the cursor): a file opens; in the tree a folder opens or
       * closes, in the list it is entered (`..` goes up). */
      async click({ object, input, ctx }) {
        const uri = String(input.uri);
        await activate(ctx, object);
        if (input.kind === "up") return enter(object, uri);
        object.fields.selected = uri;
        object.fields.selection = [uri];
        object.fields.anchor = uri;
        ctx.get(State).steered.delete(object.id);
        if (isFolder(String(input.kind))) void workOn(ctx, uri);
        if (input.kind === "file") detach(ctx, OpenResource, { uri, reveal: false });
        else if (object.fields.mode === "list") enter(object, uri);
        else if (isFolder(String(input.kind))) toggle(object, uri);
      },
      /** The cursor moves `by` rows (or to "first", "last"), or to the row `to` (Shift+click);
       * `extend` (Shift) selects from the anchor to it, else it selects only the row it lands on. */
      async move({ object, input, ctx }) {
        await activate(ctx, object);
        const all = (await cachedTree(ctx, object)).filter((r) => !isNote(r));
        if (!all.length) return;
        const at = all.findIndex((r) => r.uri === object.fields.selected);
        const by = input.by;
        const row = input.to ? all.findIndex((r) => r.uri === input.to) : undefined;
        if (row !== undefined && row < 0) return;
        const to =
          row ??
          (by === "first"
            ? 0
            : by === "last"
              ? all.length - 1
              : Math.max(0, Math.min(all.length - 1, (at < 0 ? -1 : at) + (Number(by) || 0))));
        const uri = (all[to] as Row).uri;
        if (uri !== object.fields.selected) ctx.get(State).steered.add(object.id);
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
      async right({ object, ctx }) {
        await activate(ctx, object);
        const all = await cachedTree(ctx, object);
        const i = all.findIndex((r) => r.uri === object.fields.selected);
        const row = all[i];
        if (!row || !isFolder(row.kind)) return;
        if (object.fields.mode === "list") return enter(object, row.uri);
        if (!row.expanded) return toggle(object, row.uri);
        const child = all[i + 1];
        if (child && child.depth > row.depth && !isNote(child)) {
          ctx.get(State).steered.add(object.id);
          select(object, child.uri);
        }
      },
      /** Left: in the tree an open folder closes, else the cursor goes to the folder above; in
       * the list, the folder above is entered. */
      async left({ object, ctx }) {
        await activate(ctx, object);
        const all = await cachedTree(ctx, object);
        if (object.fields.mode === "list") {
          const up = all.find((r) => r.kind === "up");
          if (up) enter(object, up.uri);
          return;
        }
        const row = all.find((r) => r.uri === object.fields.selected);
        if (!row) return;
        if (isFolder(row.kind) && row.expanded) return toggle(object, row.uri);
        const parent = all.find((r) => r.uri === above(row.uri));
        if (parent && row.depth > 0) {
          ctx.get(State).steered.add(object.id);
          select(object, parent.uri);
        }
      },
      /** Space (the cursor's row) or Ctrl+click (`uri`): in or out of the selection; the
       * cursor goes there. */
      async toggle({ object, input, ctx }) {
        await activate(ctx, object);
        const uri: string = input.uri ? String(input.uri) : object.fields.selected;
        if (uri !== object.fields.selected) ctx.get(State).steered.add(object.id);
        object.fields.selected = uri;
        if (!uri) return;
        const set = new Set<string>(object.fields.selection);
        if (!set.delete(uri)) set.add(uri);
        object.fields.selection = [...set];
        object.fields.anchor = uri;
      },
      /** Selects `uris` (when absent every file and folder, without the storages they are in, `..`
       * and errors; none with []). */
      async select({ object, input, ctx }) {
        await activate(ctx, object);
        object.fields.selection = Array.isArray(input.uris)
          ? input.uris.map(String)
          : (await cachedTree(ctx, object))
              .filter((r) => r.kind !== "up" && !isNote(r) && !r.root)
              .map((r) => r.uri);
      },
      /** A breadcrumb's folder: the list enters it; the tree opens down to it and selects it. */
      async go({ object, input, ctx }) {
        await activate(ctx, object);
        const uri = String(input.uri);
        if (object.fields.mode === "list") return enter(object, uri);
        if (uri === TOP || !holds(topOfView(object), uri)) return;
        openTo(object, uri);
        select(object, uri);
      },
      /** "tree" or "list"; the list starts at the folder the breadcrumb shows. */
      async mode({ object, input, ctx }) {
        const mode = input.mode === "list" ? "list" : "tree";
        if (mode === object.fields.mode) return;
        if (mode === "list")
          object.fields.folder = await crumbBase(ctx, object, await cachedTree(ctx, object));
        object.fields.mode = mode;
      },
      /** Sorts each folder's entries `by` "name" or "modified", the other way round with `desc`. */
      async sort({ object, input }) {
        object.fields.sort = {
          by: input.by === "modified" ? "modified" : "name",
          desc: input.desc === true,
        };
      },
      /** Follows the editor in front from now on (`on`), or no more. */
      async follow({ object, input, ctx }) {
        object.fields.follow = input.on === true;
        const { active, user } = deskOf(ctx);
        const front = active ? await ctx.get(Views).get(active) : undefined;
        const uri = front?.params.uri;
        // once the action is done: it works on a copy of the object, written back when it ends
        if (object.fields.follow && front && typeof uri === "string" && uri)
          void ctx
            .get(Views)
            .reload(object.id)
            .then(
              () => ctx.get(State).follow(front.params, user),
              (e) => console.warn(`the explorer does not follow ${uri}`, e),
            );
      },
      /** A connection's first scroll: opens its own window (it runs the next ones there). */
      async scroll({ object, input, by, ctx }) {
        const views = ctx.get(Views);
        const id = connectionViewId(object.id, by);
        const window = windowOf(input);
        if (await views.get(id)) return views.update(id, { window });
        // whose explorer it is, whose window it is
        const params = object.params.user ? { user: object.params.user } : {};
        await views.open({ id, type: EXPLORER_WINDOW_TYPE, of: object.id, client: by, params });
        await views.update(id, { window });
      },
      async run({ object, input, ctx }) {
        await activate(ctx, object);
        if (input.uri && !(object.fields.selection ?? []).includes(String(input.uri)))
          select(object, String(input.uri));
        runItem(ctx, input, object.fields.selection as string[]);
      },
      async drop({ input, ctx }) {
        detach(ctx, Drop, { from: fromList(input.from), to: String(input.to) });
      },
    },
  }),

  // One connection's window of an explorer: the rows its page shows (a connection view, never a
  // tab of its own).
  viewType({
    type: EXPLORER_WINDOW_TYPE,
    fields: ["window"],
    data: ["offset", "rows", "at"],
    on: [FoldersListed],
    async load(view, ctx) {
      view.fields.window ??= WINDOW;
      const explorer = view.of ? await ctx.get(Views).get(view.of) : undefined;
      if (!explorer) {
        Object.assign(view.data, { offset: 0, rows: [], at: "" });
        return;
      }
      // another folder of the list, or the other mode: the window starts at the top again
      const at = JSON.stringify([explorer.fields.mode, explorer.fields.folder ?? ""]);
      if (view.data.at !== undefined && view.data.at !== at) view.fields.window = WINDOW;
      view.data.at = at;
      const all = await cachedTree(ctx, explorer);
      Object.assign(view.data, await cut(ctx, all, view.fields.window));
    },
    // reloaded after every change of its explorer, and of any resource (its rows may change)
    watches: () => true,
    readerActions: ["scroll"],
    components: () => [],
    actions: {
      async scroll({ object, input }) {
        object.fields.window = windowOf(input);
      },
    },
  }),

  // Every mount: its name, its place, its storage, in the settings dialog (the page's MountsTable):
  // the same commands and forms as the explorer's. The list does not wait for the storages: each is
  // asked whether it answers, and the list is shown again when that changed (MountsChecked).
  viewType({
    type: MOUNTS_TYPE,
    title: "Mounts",
    icon: "hard-drive",
    on: [FilesRefreshed, MountsChecked],
    data: ["mounts", "types", "labels"],
    async load(object, ctx) {
      const { workspace, runtime } = ctx;
      const state = ctx.get(State);
      void state.check(() => silent(ctx), true);
      object.data.mounts = await Promise.all(
        workspace.mounts().map(async (m) => {
          const error = state.silent[m.root];
          const { icon, text } = await storageOf(ctx, m);
          return {
            ...{ name: m.name, title: m.title, uri: m.root, mountPoint: `/${m.mountPoint}` },
            ...{ storage: text, icon, ...(error ? { error } : {}) },
          };
        }),
      );
      object.data.types = (await runtime.run(ListStorageTypes, {})).types.map(
        ({ id, title, icon }) => ({ id, title, icon }),
      );
      object.data.labels = await texts({
        ...mountLabels(ctx),
        unmount: ctx.t("mounts.unmount", "Unmount…"),
        silent: ctx.t("mounts.silent", "Not connected"),
        add: ctx.t("mounts.add", "Mount a storage"),
      });
    },
    components: () => [{ id: "root", component: "MountsTable" }],
    actions: {
      /** The page shows the list: the storages are asked again. */
      async check({ ctx }) {
        void ctx.get(State).check(() => silent(ctx));
      },
      async mount({ input, ctx }) {
        detach(ctx, MountStorage, { type: String(input.type) });
      },
      async configure({ input, ctx }) {
        detach(ctx, ConfigureMount, { name: String(input.name) });
      },
      async reconnect({ input, ctx }) {
        detach(ctx, Reconnect, { name: String(input.name) });
      },
      async unmount({ input, ctx }) {
        detach(ctx, Unmount, { name: String(input.name) });
      },
    },
  }),

  viewType({
    type: PROPERTIES_TYPE,
    title: "File Properties",
    icon: "info",
    // the view in front, the selection of the view last used, a Refresh
    on: [ShownChanged, FilesRefreshed, FileInfoChanged],
    data: ["uri", "title", "lines", "editors", "isFile", "labels", "info", "shown"],
    async load(object, ctx) {
      const { workspace, runtime } = ctx;
      const locale = await ctx.get(L10n).locale();
      const [uri] = await ctx.get(State).of(object.params.user).shown();
      object.data.uri = uri ?? "";
      // the buttons' row, once: none while there is nothing to open
      object.data.shown = uri ? [{}] : [];
      object.data.info = ctx.get(State).info;
      object.data.editors = [];
      object.data.isFile = false;
      object.data.labels = await texts({
        open: ctx.t("properties.open", "Open"),
        copyPath: ctx.t("properties.copyPath", "Copy Path"),
        reveal: ctx.t("properties.reveal", "Reveal"),
      });
      if (!uri) {
        object.data.title = await ctx.t("properties.none", "Nothing selected");
        object.data.lines = [];
        return;
      }
      if ((await kindAt(workspace, uri)) === "virtual") {
        // a folder that only leads to the storages mounted in it
        object.data.title = nameOf(uri);
        object.data.lines = [
          { text: await ctx.t("properties.uri", "Location: {uri}", { uri }) },
          {
            text: await ctx.t("properties.kind", "Kind: {kind}", {
              kind: await ctx.t("kind.folder", "folder"),
            }),
          },
        ];
        return;
      }
      const at = locate(workspace, uri);
      let failure: string | undefined;
      const stats =
        at.path === "/"
          ? { kind: "directory" as const }
          : await at.files.stats(at.path).catch((e: Error) => {
              failure = e.message;
              return null;
            });
      if (stats === null) {
        object.data.lines = [
          {
            text: await ctx.t("properties.unavailable", "Unavailable: {error}", {
              error: await explained(ctx, at.resource.mount, failure ?? ""),
            }),
          },
        ];
        return;
      }
      object.data.title = at.name;
      if (!stats) {
        object.data.lines = [{ text: await ctx.t("properties.gone", "{uri} is gone", { uri }) }];
        return;
      }
      const kind =
        at.path === "/"
          ? await ctx.t("kind.project", "project")
          : stats.kind === "directory"
            ? await ctx.t("kind.folder", "folder")
            : await ctx.t("kind.file", "file");
      const lines = [
        await ctx.t("properties.uri", "Location: {uri}", { uri: at.uri }),
        await ctx.t("properties.kind", "Kind: {kind}", { kind }),
        await ctx.t("properties.storage", "Storage: {storage}", {
          storage: (await storageOf(ctx, at.resource.mount)).text,
        }),
      ];
      if (stats.kind === "file") {
        // the files fragment knows the editors (each fragment declares its own)
        const { editors } = await runtime.run(EditorsFor, { uri: at.uri });
        const def = editors.find((e) => e.default);
        lines.push(
          await ctx.t("properties.size", "Size: {size}", {
            size: await formatSize(ctx, stats.size),
          }),
          await ctx.t("properties.modified", "Modified: {date}", {
            date: formatDate(locale, stats.lastModified),
          }),
          await ctx.t("properties.type", "Type: {type}", {
            type: await typeOf(ctx, at.name, at.resource.mime),
          }),
          await ctx.t("properties.opensIn", "Opens in: {editor}", {
            editor: def ? def.name : await ctx.t("properties.nothing", "nothing here"),
          }),
        );
        object.data.isFile = true;
        object.data.editors = await Promise.all(
          editors.map(async (e) => ({
            id: e.id,
            label: e.default
              ? await ctx.t("properties.openWithDefault", "Open with {editor} (default)", {
                  editor: e.name,
                })
              : await ctx.t("properties.openWith", "Open with {editor}", { editor: e.name }),
          })),
        );
      }
      object.data.lines = lines.map((line) => ({ text: line }));
    },
    watches: () => true,
    readerActions: ["open", "openWith", "reveal", "run"],
    components: () => [
      column("root", ["title", "lines", "details", "shown", "editors"]),
      text("title", bind("/title"), "h4"),
      { id: "lines", component: "Column", children: { componentId: "line", path: "/lines" } },
      text("line", bind("text"), "caption"),
      // what other fragments know about the file, asked by the page as its member
      { id: "details", component: "FileDetails" },
      { id: "shown", component: "Column", children: { componentId: "buttons", path: "/shown" } },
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
      async open({ object, ctx }) {
        if (object.data.uri) detach(ctx, OpenResource, { uri: object.data.uri });
      },
      async openWith({ object, input, ctx }) {
        detach(ctx, OpenWith, { uri: object.data.uri, editor: String(input.editor) });
      },
      async reveal({ object, ctx }) {
        if (object.data.uri) detach(ctx, Reveal, { uri: object.data.uri });
      },
      /** A status's command. */
      async run({ input, ctx }) {
        runItem(ctx, input);
      },
    },
  }),

  viewType({
    type: PANEL_TYPE,
    title: "File Panel",
    icon: "columns-2",
    ...folderList,
    components: () => [{ id: "root", component: "FilePanel" }],
  }),

  // One of the two panes: the same for everybody but for what it lists, which is each connection's
  // own (`PANE_WINDOW_TYPE`), so that a phone does not change the folders of a desktop.
  viewType({
    type: PANE_TYPE,
    title: "File Pane",
    icon: "columns-2",
    data: ["folder", "labels"],
    async load(object, ctx) {
      object.data.folder = object.params.folder;
      object.data.labels = await texts({
        copy: ctx.t("panes.copy", "Copy to {folder}"),
        move: ctx.t("panes.move", "Move to {folder}"),
        opposite: ctx.t("panes.opposite", "Opposite pane"),
      });
    },
    components: () => [{ id: "root", component: "FilePane" }],
    actions: {
      /** Opens the connection's own list, from what its page kept of it. */
      async own({ object, input, by, ctx }) {
        const views = ctx.get(Views);
        const id = connectionViewId(object.id, by);
        if (await views.get(id)) return;
        const folder = typeof input.folder === "string" ? input.folder : object.params.folder;
        await views.open({
          id,
          type: PANE_WINDOW_TYPE,
          of: object.id,
          client: by,
          params: { folder },
        });
        const sort = input.sort as { by?: unknown; desc?: unknown } | undefined;
        await views.update(id, {
          look: input.look === "thumbnails" ? "thumbnails" : "details",
          ...(sort?.by ? { sort: { by: String(sort.by), desc: sort.desc === true } } : {}),
        });
      },
    },
  }),

  viewType({ type: PANE_WINDOW_TYPE, ...folderList, components: () => [] }),
];
