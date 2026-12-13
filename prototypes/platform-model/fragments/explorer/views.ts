// The explorer as ONE view object per workspace (id "explorer"), shared by every connection: two
// tabs, a phone and an agent see the same tree, selection and form, and any of them may act.
//
//   data    the projects, each a tree flattened into rows (folders open per `expanded`), the
//           selected entry's properties and "Open with" choices, the storages to mount on
//   fields  selected (a URI), expanded (folder URIs), name (the form's one input),
//           mountName, mountRoot
//   actions click {uri, kind}   a folder opens or closes, a file is selected and opened
//           openWith {provider} the selection in one editor of its MIME type, by provider id
//           newFile, newFolder  in the selected folder (or the selected file's), named `name`
//           rename, move, copy  the selection: to `name` (a name), a folder, a path
//           delete, refresh, mount {backend}
//
// It holds no data and knows no files beyond the contracts: it lists, moves and copies through
// `ProjectFiles` (a real FilesApi), opens through the resource's "editor" view, and tells the
// workspace what changed (`resource.changed()`), which reloads the editors showing it.
//
// Source: statewalker-platform apps/files fragments/files/client/ (explorer.tsx, tree-view.tsx,
// selection.ts, commands.ts, properties.tsx, transfers.ts) and statewalker-shell-theia
// protos/p3-explorer, p5-contributions (Open With). Simplified (NOTES.md §12): one selected entry
// (no multi-selection, no keyboard), no drag and drop, no clipboard (Copy takes a target path),
// no context menu, no file panels, no transfer progress, no i18n.

import {
  act,
  bind,
  column,
  divider,
  field,
  list,
  row,
  text,
  treeRow,
} from "../../src/a2ui/messages.ts";
import { Editor } from "../../src/a2ui/views.ts";
import { viewType } from "../../src/model/fragment.ts";
import { Views } from "../../src/model/runtime-api.ts";
import type { Project, Resource, Workspace } from "../../src/model/workspace.ts";
import type { View, ViewRef } from "../../src/views/runtime-views.ts";
import { type FilesSpec, ProjectFiles } from "../files/api.ts";
import { FILE_TRANSFER, type FileTransferProps, Mount, OpenResource } from "./api.ts";

export const EXPLORER_TYPE = "explorer/explorer";

const MAX_ROWS = 500;

interface Row {
  uri: string;
  kind: "file" | "directory";
  name: string;
  depth: number;
  icon: "folder" | "folder-open" | "file";
  selected: boolean;
}

const describeStorage = ({ backend, root, handle }: FilesSpec) =>
  `${backend}${root || handle ? `: ${root ?? handle}` : ""}`;

const uriOf = (project: Project, path: string) =>
  `resource://${project.name}${path === "/" ? "" : path}`;

const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));

const formatSize = (n: number) =>
  n < 1024
    ? `${n} B`
    : n < 1048576
      ? `${(n / 1024).toFixed(1)} KB`
      : `${(n / 1048576).toFixed(1)} MB`;

/** The project's tree, folders first, open folders expanded, as rows. */
async function rows(project: Project, object: View): Promise<Row[]> {
  const { files } = project.require(ProjectFiles);
  const expanded = new Set<string>(object.fields.expanded ?? []);
  const out: Row[] = [];
  const walk = async (path: string, depth: number) => {
    const entries = [];
    for await (const e of files.list(path)) if (!e.name.startsWith(".")) entries.push(e);
    entries.sort((a, b) =>
      a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "directory" ? -1 : 1,
    );
    for (const e of entries) {
      if (out.length >= MAX_ROWS) return;
      const uri = uriOf(project, e.path);
      const open = expanded.has(uri);
      out.push({
        uri,
        kind: e.kind,
        name: e.name,
        depth,
        icon: e.kind === "directory" ? (open ? "folder-open" : "folder") : "file",
        selected: object.fields.selected === uri,
      });
      if (e.kind === "directory" && open) await walk(e.path, depth + 1);
    }
  };
  await walk("/", 0);
  return out;
}

/** What the properties panel shows for the selected entry. */
async function properties(workspace: Workspace, uri: string) {
  const resource = workspace.resource(uri);
  const storage = resource.project.require(ProjectFiles);
  const stats = await storage.files.stats(`/${resource.path}`);
  if (!stats) return undefined;
  const lines = [
    `Name: ${resource.path.split("/").pop()}`,
    `Kind: ${stats.kind === "directory" ? "folder" : "file"}`,
    `Storage: ${describeStorage(storage.spec)}`,
  ];
  if (stats.kind === "file") {
    const editor = resource.registry.view(resource, Editor.id);
    lines.push(
      `Size: ${formatSize(stats.size)}`,
      `Modified: ${stats.lastModified ? new Date(stats.lastModified).toISOString() : "?"}`,
      `Type: ${resource.mime}`,
      `Opens in: ${editor?.id ?? "nothing"} (${editor?.source ?? "-"})`,
      `Offers: ${[...new Set(resource.list().map((a) => a.id))].join(", ")}`,
    );
  }
  const openWith =
    stats.kind === "file"
      ? resource.registry
          .match(resource)
          .filter((p) => p.view === Editor.id)
          .map((p) => ({ id: p.id, label: `Open with ${p.id}` }))
      : [];
  return { lines: lines.map((label) => ({ label })), openWith };
}

/** The selection and its folder: where new entries go. */
function where(object: View, workspace: Workspace) {
  const selected: string = object.fields.selected ?? "";
  if (!selected) {
    const project = workspace.projects()[0];
    return { project, folder: "", resource: undefined as Resource | undefined };
  }
  const resource = workspace.resource(selected);
  const isFolder = kindOf(object, selected) === "directory";
  return {
    project: resource.project,
    folder: isFolder ? resource.path : parentOf(resource.path),
    resource,
  };
}

const kindOf = (object: View, uri: string) =>
  (object.data.projects ?? [])
    .flatMap((p: { rows: Row[] }) => p.rows)
    .find((r: Row) => r.uri === uri)?.kind;

const join = (folder: string, name: string) => (folder ? `${folder}/${name}` : name);

const needName = (object: View): string => {
  const name = String(object.fields.name ?? "").trim();
  if (!name) throw new Error("Type a name first");
  return name;
};

const needSelection = (object: View, workspace: Workspace): Resource => {
  const { resource } = where(object, workspace);
  if (!resource) throw new Error("Select a file or folder first");
  return resource;
};

/** Closes the editors of `uri` and of everything under it. */
async function closeEditors(workspace: Workspace, uri: string) {
  const views = workspace.require(Views);
  // Editor ids carry their URI: `editor:<uri>`, `editor:<uri>#<provider>`, and those of files
  // under a moved or deleted folder.
  const own = `editor:${uri}`;
  for (const id of await views.list())
    if (id === own || id.startsWith(`${own}#`) || id.startsWith(`${own}/`)) views.close(id);
}

export const views = () => [
  viewType({
    type: EXPLORER_TYPE,
    fields: ["selected", "expanded", "name", "mountName", "mountRoot"],
    data: ["title", "status", "projects", "props", "upload", "backends"],
    async load(object, { workspace, runtime }) {
      object.fields.expanded ??= [];
      object.fields.selected ??= "";
      object.fields.name ??= "untitled.md";
      object.fields.mountName ??= "";
      object.fields.mountRoot ??= "";
      object.data.title = `Workspace ${workspace.id}`;
      object.data.status ??= "";
      object.data.projects = [];
      for (const project of workspace.projects()) {
        const storage = project.require(ProjectFiles);
        let error = "";
        let tree: Row[] = [];
        try {
          tree = await rows(project, object);
        } catch (e) {
          error = String((e as Error)?.message ?? e); // a local folder whose grant is gone, say
        }
        object.data.projects.push({
          name: project.name,
          label: `${project.name}  (${describeStorage(storage.spec)})`,
          error,
          rows: tree,
        });
      }
      const selected: string = object.fields.selected;
      object.data.props = selected
        ? ((await properties(workspace, selected).catch(() => undefined)) ?? {
            lines: [{ label: `${selected} is gone` }],
            openWith: [],
          })
        : { lines: [{ label: "Nothing selected" }], openWith: [] };
      const { project, folder } = where(object, workspace);
      object.data.upload = {
        folder: project ? uriOf(project, `/${folder}`.replace(/\/$/, "") || "/") : "",
        selected: selected && kindOf(object, selected) === "file" ? selected : "",
      } satisfies FileTransferProps;
      // A picked local folder needs the page (a user gesture): the page mounts those itself.
      object.data.backends = runtime.backends().filter((b) => b !== "local");
    },
    // Any change of any resource may change the tree or the properties.
    watches: () => true,
    components: (object) => {
      const backends: string[] = object.data.backends ?? [];
      return [
        column("root", [
          "title",
          "projects",
          "divider",
          "selection",
          "ops",
          "transfer",
          "divider2",
          "mount",
        ]),
        text("title", bind("/title"), "h3"),
        list("projects", "project", "/projects"),
        column("project", ["project.head", "project.error", "project.rows"]),
        text("project.head", bind("label"), "h4"),
        text("project.error", bind("error"), "caption"),
        list("project.rows", "entry", "rows"),
        treeRow("entry", {
          label: bind("name"),
          depth: bind("depth"),
          icon: bind("icon"),
          selected: bind("selected"),
          action: "click",
          context: { uri: bind("uri"), kind: bind("kind") },
        }),
        divider("divider"),
        column("selection", ["props.title", "props", "openWith"]),
        text("props.title", "Properties", "h4"),
        list("props", "prop", "/props/lines"),
        text("prop", bind("label"), "caption"),
        list("openWith", "openWith.item", "/props/openWith"),
        act("openWith.item", bind("label"), "openWith", { provider: bind("id") }, "borderless"),
        column("ops", ["ops.name", "ops.buttons"]),
        field("ops.name", "Name or target path", bind("/name")),
        row("ops.buttons", [
          "op.newFile",
          "op.newFolder",
          "op.rename",
          "op.move",
          "op.copy",
          "op.delete",
          "op.refresh",
        ]),
        act("op.newFile", "New file", "newFile"),
        act("op.newFolder", "New folder", "newFolder"),
        act("op.rename", "Rename", "rename"),
        act("op.move", "Move to folder", "move"),
        act("op.copy", "Copy to", "copy"),
        act("op.delete", "Delete", "delete"),
        act("op.refresh", "Refresh", "refresh"),
        {
          id: "transfer",
          component: FILE_TRANSFER,
          folder: bind("/upload/folder"),
          selected: bind("/upload/selected"),
        },
        divider("divider2"),
        row("mount", ["mount.name", "mount.root", ...backends.map((b) => `mount.${b}`)]),
        field("mount.name", "Project", bind("/mountName")),
        field("mount.root", "Root (folder, OPFS name)", bind("/mountRoot")),
        ...backends.map((b) => act(`mount.${b}`, `Mount on ${b}`, "mount", { backend: b })),
      ];
    },
    actions: {
      async click({ object, input, scope }) {
        const uri = String(input.uri);
        object.fields.selected = uri;
        if (input.kind === "directory") {
          const expanded = new Set<string>(object.fields.expanded);
          if (!expanded.delete(uri)) expanded.add(uri);
          object.fields.expanded = [...expanded];
        } else {
          await scope.runtime.run(OpenResource, { uri });
        }
      },
      async openWith({ object, input, scope }) {
        const resource = needSelection(object, scope.workspace);
        const view = resource.getById(String(input.provider)) as
          | { open(): Promise<ViewRef> }
          | undefined;
        if (!view) throw new Error(`No editor ${input.provider} for ${resource.uri}`);
        const ref = await view.open();
        // Another editor of the same resource: its own surface.
        await scope.workspace.require(Views).open({ ...ref, id: `${ref.id}#${input.provider}` });
      },
      async newFile({ object, scope }) {
        const { project, folder } = where(object, scope.workspace);
        const resource = project.resource(join(folder, needName(object)));
        const { files } = project.require(ProjectFiles);
        if (await files.exists(`/${resource.path}`)) throw new Error(`${resource.uri} exists`);
        await files.write(`/${resource.path}`, []);
        resource.changed();
        object.fields.selected = resource.uri;
        if (folder)
          // show it: its folder opens
          object.fields.expanded = [
            ...new Set([...object.fields.expanded, uriOf(project, `/${folder}`)]),
          ];
        await scope.runtime.run(OpenResource, { uri: resource.uri });
      },
      async newFolder({ object, scope }) {
        const { project, folder } = where(object, scope.workspace);
        const path = join(folder, needName(object));
        await project.require(ProjectFiles).files.mkdir(`/${path}`);
        object.fields.selected = uriOf(project, `/${path}`);
        project.resource(path).changed();
      },
      async rename({ object, scope }) {
        const resource = needSelection(object, scope.workspace);
        await moveTo(
          object,
          scope.workspace,
          resource,
          join(parentOf(resource.path), needName(object)),
        );
      },
      async move({ object, scope }) {
        const resource = needSelection(object, scope.workspace);
        const folder = needName(object).replace(/^\/|\/$/g, "");
        await moveTo(
          object,
          scope.workspace,
          resource,
          join(folder, resource.path.split("/").pop() ?? ""),
        );
      },
      async copy({ object, scope }) {
        const resource = needSelection(object, scope.workspace);
        const target = needName(object).replace(/^\//, "");
        const { files } = resource.project.require(ProjectFiles);
        if (!(await files.copy(`/${resource.path}`, `/${target}`)))
          throw new Error(`Cannot copy ${resource.uri} to ${target}`);
        resource.project.resource(target).changed();
      },
      async delete({ object, scope }) {
        const resource = needSelection(object, scope.workspace);
        await resource.project.require(ProjectFiles).files.remove(`/${resource.path}`);
        await closeEditors(scope.workspace, resource.uri);
        object.fields.selected = "";
        resource.changed();
      },
      async refresh() {}, // the hub reloads the object after every action
      async mount({ object, input, scope }) {
        await scope.runtime.run(Mount, {
          name: String(object.fields.mountName ?? ""),
          backend: String(input.backend),
          ...(object.fields.mountRoot ? { root: String(object.fields.mountRoot) } : {}),
        });
        object.fields.mountName = "";
        object.fields.mountRoot = "";
      },
    },
  }),
];

async function moveTo(object: View, workspace: Workspace, resource: Resource, target: string) {
  const { files } = resource.project.require(ProjectFiles);
  if (await files.exists(`/${target}`)) throw new Error(`${target} exists`);
  if (!(await files.move(`/${resource.path}`, `/${target}`)))
    throw new Error(`Cannot move ${resource.uri} to ${target}`);
  await closeEditors(workspace, resource.uri);
  const moved = resource.project.resource(target);
  object.fields.selected = moved.uri;
  resource.changed();
  moved.changed();
}
