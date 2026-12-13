// The explorer's view objects, each shared by every connection (two tabs, a phone and an agent
// see the same tree, selection and panels, and any of them may act):
//
//   explorer (one per workspace)  fields: selected (a URI), expanded (open folders' URIs),
//            closed (closed projects' roots: a project, a new one too, shows open). data: rows (each project a root, then its open folders, flattened),
//            the toolbar and context menu items, the upload target.
//            actions: click {uri, kind}  a folder or project opens or closes, a file opens
//                     run {command, uri}  a menu item, on that entry (not waited for)
//                     drop {from, to}     entries dragged onto a folder: asks Copy or Move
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
  EXPLORER,
  FILE_TRANSFER,
  type FileTransferProps,
  OpenResource,
  OpenWith,
  Reveal,
} from "./api.ts";
import { defaultEditor, editorsOf } from "./commands.ts";
import { kindOf, locate, parentUri } from "./ops.ts";
import { EXPLORER_TYPE, PANEL_TYPE, PROPERTIES_TYPE, State } from "./state.ts";

const MAX_ROWS = 1000;

interface Row {
  uri: string;
  kind: "mount" | "directory" | "file" | "error";
  name: string;
  depth: number;
  icon: string;
  selected: boolean;
  expanded: boolean;
}

export const describeStorage = ({ backend, root, handle, s3 }: FilesSpec) =>
  s3
    ? `s3: ${s3.bucket}${s3.prefix ? `/${s3.prefix}` : ""} @ ${s3.endpoint}`
    : `${backend}${root || handle ? `: ${root ?? handle}` : ""}`;

const ICONS: Record<string, string> = { s3: "cloud", sqlite: "database", local: "hard-drive" };
const projectUri = (p: Project) => `resource://${p.name}`;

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

const fileIcon = (name: string) =>
  /\.(png|jpe?g|gif|webp|svg)$/i.test(name)
    ? "image"
    : /\.(md|txt)$/i.test(name)
      ? "file-text"
      : "file";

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

/** Each project a root row, then its open folders' entries. */
async function treeRows(workspace: Workspace, object: View): Promise<Row[]> {
  const { showHidden, foldersFirst } = await settingsOf(workspace);
  const roots = workspace.projects();
  const expanded = new Set<string>(object.fields.expanded ?? []);
  const closed = new Set<string>(object.fields.closed ?? []);
  const selected = object.fields.selected;
  const out: Row[] = [];
  for (const project of roots) {
    const storage = project.require(ProjectFiles);
    const uri = projectUri(project);
    const open = !closed.has(uri);
    out.push({
      uri,
      kind: "mount",
      name: `${project.name} · ${describeStorage(storage.spec)}`,
      depth: 0,
      icon: ICONS[storage.spec.backend] ?? "folder",
      selected: selected === uri,
      expanded: open,
    });
    if (!open) continue;
    const walk = async (path: string, depth: number) => {
      const entries = [];
      for await (const e of storage.files.list(path))
        if (showHidden || !e.name.startsWith(".")) entries.push(e);
      entries.sort(order(foldersFirst));
      for (const e of entries) {
        if (out.length >= MAX_ROWS) return;
        const child = `${uri}${e.path}`;
        const isOpen = e.kind === "directory" && expanded.has(child);
        out.push({
          uri: child,
          kind: e.kind,
          name: e.name,
          depth,
          icon: e.kind === "directory" ? (isOpen ? "folder-open" : "folder") : fileIcon(e.name),
          selected: selected === child,
          expanded: isOpen,
        });
        if (isOpen) await walk(e.path, depth + 1);
      }
    };
    try {
      await walk("/", 1);
    } catch (e) {
      // a local folder whose grant is gone, an S3 bucket that refuses the key
      out.push({
        uri: `${uri}#error`,
        kind: "error",
        name: String((e as Error)?.message ?? e),
        depth: 1,
        icon: "alert",
        selected: false,
        expanded: false,
      });
    }
  }
  return out;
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

/** A row of tool buttons from the data at `path` ({ title, command } each). */
const toolbar = (id: string, path: string) => [
  { id, component: "Row", children: { componentId: `${id}.item`, path }, align: "center" },
  ...act(`${id}.item`, bind("title"), "run", { command: bind("command") }, "borderless"),
];

export const views = () => [
  viewType({
    type: EXPLORER_TYPE,
    fields: ["selected", "expanded", "closed"],
    data: ["rows", "toolbar", "menu", "upload", "labels"],
    async load(object, { workspace }) {
      const l10n = workspace.require(L10n);
      const t = await l10n.translator(EXPLORER);
      object.fields.selected ??= "";
      object.data.rows = await treeRows(workspace, object);
      object.data.toolbar = await l10n.menus(workspace.registry.menus("explorer/title"));
      object.data.menu = await l10n.menus(workspace.registry.menus("explorer/context"));
      object.data.labels = { title: t("explorer.title", "Explorer") };
      const selected: string = object.fields.selected;
      const row = (object.data.rows as Row[]).find((r) => r.uri === selected);
      const first = workspace.projects()[0];
      object.data.upload = {
        folder: !row
          ? first
            ? projectUri(first)
            : ""
          : row.kind === "file"
            ? parentUri(row.uri)
            : row.uri,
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
      ...toolbar("tools", "/toolbar"),
      {
        id: "tree",
        component: "Column",
        children: { componentId: "entry", path: "/rows" },
      },
      {
        id: "entry",
        component: "TreeRow",
        label: bind("name"),
        depth: bind("depth"),
        icon: bind("icon"),
        kind: bind("kind"),
        uri: bind("uri"),
        selected: bind("selected"),
        expanded: bind("expanded"),
        action: { event: { name: "click", context: { uri: bind("uri"), kind: bind("kind") } } },
      },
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
          const key = input.kind === "mount" ? "closed" : "expanded";
          const set = new Set<string>(object.fields[key] ?? []);
          if (!set.delete(uri)) set.add(uri);
          object.fields[key] = [...set];
        }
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
        folder = locate(workspace, `resource://${folder.resource.project.name}`);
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
      const project = folder.resource.project.name;
      object.data.crumbs = [
        { uri: `resource://${project}`, label: project },
        ...segments.map((s, i) => ({
          uri: `resource://${project}/${segments.slice(0, i + 1).join("/")}`,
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
