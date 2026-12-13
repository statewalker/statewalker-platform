// The explorer's commands: apps/files' files commands, run by the menus, the keys, the views'
// buttons, the JSON API and agents alike. Each works through `ProjectFiles` (ops.ts), asks through
// the workbench's dialogs only when an answer was not given as an argument, and tells the
// workspace what changed, which reloads the views showing it.

import { Editor } from "../../src/a2ui/views.ts";
import { fromBase64, toBase64 } from "../../src/model/base64.ts";
import { command } from "../../src/model/fragment.ts";
import { Settings, Views } from "../../src/model/runtime-api.ts";
import type { View } from "../../src/model/tokens.ts";
import { mountPointOf, type Resource, type Workspace } from "../../src/model/workspace.ts";
import type { ViewRef } from "../../src/views/runtime-views.ts";
import { FileContent } from "../files/api.ts";
import { L10n, type Translate } from "../l10n/api.ts";
import { Workbench } from "../workbench/api.ts";
import {
  CollapseAll,
  ConfigureDefaultEditor,
  Copy,
  CopyPath,
  CopyTo,
  Cut,
  Delete,
  Download,
  Drop,
  Duplicate,
  EditMount,
  EditorsFor,
  EXPLORER,
  EXPLORER_VIEW,
  isExplorerId,
  MOUNTS_VIEW,
  Mount,
  Move,
  MoveTo,
  NewExplorer,
  NewFile,
  NewFolder,
  NewPanel,
  OpenFile,
  OpenPanel,
  OpenResource,
  OpenWith,
  Paste,
  PROPERTIES_VIEW,
  Properties,
  Refresh,
  Rename,
  Reveal,
  ShowExplorer,
  Unmount,
  Upload,
} from "./api.ts";
import {
  childUri,
  closeEditors,
  followEditors,
  isRoot,
  kindOf,
  locate,
  nameOf,
  parentUri,
  transfer,
  within,
} from "./ops.ts";
import { EXPLORER_TYPE, PANEL_TYPE, PROPERTIES_TYPE, State } from "./state.ts";

export const ASSOCIATIONS = `${EXPLORER}/associations`;
const CONFIRM_DELETE = `${EXPLORER}/confirmDelete`;
const cancelled = { cancelled: true as const };
const textsOf = (workspace: Workspace) => workspace.require(L10n).translator(EXPLORER);

/** The editors that take a resource, best first, one per provider id. */
export const editorsOf = (resource: Resource) => [
  ...new Map(
    resource.registry
      .match(resource)
      .filter((p) => p.view === Editor.id)
      .map((p) => [p.id, p]),
  ).values(),
];

/** The editors that take a resource, as a setting's choices: each named as people say it. */
const EDITOR_NAMES: Record<string, string> = {
  "markdown/editor": "Markdown Editor (source and preview)",
  "portable-text/editor": "Rich Text (Portable Text)",
  "files/text-editor": "Text Editor",
  "image/viewer": "Image Viewer",
  "pdf/viewer": "PDF Viewer",
};
/** An editor's name as people say it ("Text Editor"), its id when it has none. */
export const editorName = (id: string) => EDITOR_NAMES[id] ?? id;
export const editorChoices = (resource: Resource) =>
  editorsOf(resource).map((e) => ({ value: e.id, label: editorName(e.id) }));

const MARKDOWN_EDITOR = `${EXPLORER}/markdownEditor`;

/** "*.md=files/text-editor, image/*=org.example.image/viewer" -> [[pattern, editor]] */
const parseAssociations = (value: unknown) =>
  String(value ?? "")
    .split(",")
    .map((s) => s.split("=").map((x) => x.trim()))
    .filter((p): p is [string, string] => p.length === 2 && !!p[0] && !!p[1]);

/** The default editor of a resource: an association (a name glob, else a MIME type), else for
 * Markdown the setting "Markdown editor", else the best editor. A choice naming an editor that
 * does not take the file is passed over. */
export async function defaultEditor(workspace: Workspace, resource: Resource) {
  const editors = editorsOf(resource);
  const name = resource.path.split("/").pop() ?? "";
  const associations = parseAssociations(await workspace.require(Settings).get(ASSOCIATIONS));
  const matches = (pattern: string) =>
    pattern.startsWith("*.")
      ? name.endsWith(pattern.slice(1))
      : pattern === resource.mime ||
        (pattern.endsWith("/*") && resource.mime.startsWith(pattern.slice(0, -1)));
  const byName = associations.filter(([p]) => p.startsWith("*."));
  const byMime = associations.filter(([p]) => !p.startsWith("*."));
  for (const [pattern, editor] of [...byName, ...byMime])
    if (matches(pattern) && editors.some((e) => e.id === editor)) return editor;
  if (resource.mime === "text/markdown") {
    const chosen = await workspace.require(Settings).get(MARKDOWN_EDITOR);
    if (editors.some((e) => e.id === chosen)) return chosen as string;
  }
  return editors[0]?.id;
}

async function openEditor(workspace: Workspace, uri: string, editor?: string) {
  const resource = workspace.resource(uri);
  const chosen = editor ?? (await defaultEditor(workspace, resource));
  const provider = chosen && (resource.getById(chosen) as View<ViewRef> | undefined);
  if (!chosen || !provider || !editorsOf(resource).some((e) => e.id === chosen))
    throw new Error(`No editor ${editor ?? ""} for ${uri} (${resource.mime})`.replace("  ", " "));
  const ref = await provider.open();
  const isDefault = chosen === (await defaultEditor(workspace, resource));
  const id = await workspace
    .require(Views)
    .open(isDefault ? ref : { ...ref, id: `${ref.id}#${chosen}` });
  workspace.require(Workbench).focus(id); // open before: its tab comes to the front
  return id;
}

const showExplorer = (workspace: Workspace) =>
  workspace.require(Views).open({ id: EXPLORER_VIEW, type: EXPLORER_TYPE });

/** Selects `uri` in the explorer last used, if it holds it (an explorer on a folder holds only
 * what is under it), else in the main one; its root and every folder above it open. */
async function reveal(workspace: Workspace, uri: string) {
  const views = workspace.require(Views);
  const last = await views.get(workspace.require(State).lastExplorer);
  const id = last && (!last.params.root || within(uri, last.params.root)) ? last.id : EXPLORER_VIEW;
  if (id === EXPLORER_VIEW) await showExplorer(workspace);
  const view = await views.get(id);
  const root = view?.params.root ?? workspace.resource(uri).project.root;
  const expanded = new Set<string>(view?.fields.expanded ?? []);
  for (let up = parentUri(uri); up.length > root.length; up = parentUri(up)) expanded.add(up);
  const closed = (view?.fields.closed ?? []).filter((c: string) => c !== root);
  // the list mode shows the folder it is in
  await views.update(id, {
    selected: uri,
    selection: [uri],
    anchor: uri,
    expanded: [...expanded],
    closed,
    ...(view?.fields.mode === "list" ? { folder: parentUri(uri) } : {}),
  });
  workspace.require(State).lastView = id;
}

/** One more explorer on `folder`: `explorer-<n>`, n one more than the highest open. */
async function openExplorer(workspace: Workspace, folder: string) {
  const views = workspace.require(Views);
  const n =
    Math.max(
      0,
      ...(await views.list()).map((id) => Number(id.match(/^explorer-(\d+)$/)?.[1] ?? 0)),
    ) + 1;
  const id = `explorer-${n}`;
  workspace.require(State).lastView = id;
  return views.open({ id, type: EXPLORER_TYPE, params: { root: folder } });
}

/** Reloads the explorer, the panels and File Properties. */
async function refreshAll(workspace: Workspace) {
  const views = workspace.require(Views);
  for (const id of await views.list())
    if (isExplorerId(id) || id === PROPERTIES_VIEW || id === MOUNTS_VIEW || id.startsWith("panel-"))
      void views.reload(id);
}

/** A name from the arguments, or asked; undefined when the dialog was cancelled. */
async function nameFor(
  workspace: Workspace,
  given: string | undefined,
  title: string,
  value: string,
): Promise<string | undefined> {
  const t = await textsOf(workspace);
  let name = given;
  if (name === undefined) {
    const answer = await workspace.require(Workbench).ask({
      title,
      inputs: [{ name: "name", label: t("dialog.name", "Name"), value }],
      choices: [
        { id: "ok", label: t("dialog.ok", "OK"), variant: "primary" },
        { id: "cancel", label: t("dialog.cancel", "Cancel") },
      ],
    });
    if (answer.choice !== "ok") return undefined;
    name = String(answer.values.name ?? "");
  }
  name = name.trim();
  if (!name || name.includes("/") || name === "." || name === "..")
    throw new Error(t("error.notName", 'Not a name: "{name}"', { name }));
  return name;
}

export const commands = () => [
  command(
    ShowExplorer,
    async ({ workspace }) => ({ surfaceId: await showExplorer(workspace) }),
    "Explorer",
  ),

  command(
    OpenResource,
    async ({ workspace }, { uri, editor, reveal: show = true }) => {
      const target = await workspace.require(State).target(uri);
      const at = locate(workspace, target);
      const kind = await kindOf(at);
      if (!kind) throw new Error(`No ${at.uri}`);
      if (kind === "directory") {
        await reveal(workspace, at.uri);
        return { surfaceId: EXPLORER_VIEW };
      }
      const surfaceId = await openEditor(workspace, at.uri, editor);
      if (show) await reveal(workspace, at.uri);
      return { surfaceId };
    },
    "Open",
  ),

  command(
    OpenWith,
    async ({ workspace, runtime }, { uri, editor }) => {
      const target = await workspace.require(State).target(uri);
      const resource = workspace.resource(target);
      let chosen = editor;
      if (!chosen) {
        const t = await textsOf(workspace);
        const def = await defaultEditor(workspace, resource);
        const answer = await workspace.require(Workbench).ask({
          title: t("openWith.title", "Open {name} with…", { name: nameOf(target) }),
          choices: [
            ...editorsOf(resource).map((e) => ({
              id: e.id,
              label:
                e.id === def
                  ? t("openWith.default", "{editor} (default)", { editor: editorName(e.id) })
                  : editorName(e.id),
              variant: e.id === def ? ("primary" as const) : ("default" as const),
            })),
            {
              id: "configure",
              label: t("openWith.configure", "Configure Default Editor for '{pattern}'…", {
                pattern: `*${extOf(target)}`,
              }),
            },
            { id: "cancel", label: t("dialog.cancel", "Cancel") },
          ],
        });
        if (answer.choice === "cancel") return cancelled;
        if (answer.choice === "configure") {
          await runtime.run(ConfigureDefaultEditor, { uri: target });
          return cancelled;
        }
        chosen = answer.choice;
      }
      return { surfaceId: await openEditor(workspace, target, chosen) };
    },
    "Open With…",
  ),

  command(
    OpenFile,
    async ({ workspace, runtime }, { path }) => {
      let uri = path;
      if (uri === undefined) {
        const t = await textsOf(workspace);
        const answer = await workspace.require(Workbench).ask({
          title: t("openFile.title", "Open File"),
          message: t("openFile.message", "A resource URI: resource://<project>/<path>"),
          inputs: [
            {
              name: "uri",
              label: t("openFile.uri", "URI"),
              value: `${workspace.projects()[0]?.root ?? "resource://"}/`,
            },
          ],
          choices: [
            { id: "ok", label: t("openFile.open", "Open"), variant: "primary" },
            { id: "cancel", label: t("dialog.cancel", "Cancel") },
          ],
        });
        if (answer.choice !== "ok") return cancelled;
        uri = String(answer.values.uri ?? "");
      }
      return runtime.run(OpenResource, { uri });
    },
    "Open File…",
  ),

  command(
    EditorsFor,
    async ({ workspace }, { uri }) => {
      const resource = workspace.resource(uri);
      const def = await defaultEditor(workspace, resource);
      return {
        editors: editorsOf(resource).map((e) => ({
          id: e.id,
          source: e.source,
          default: e.id === def,
        })),
      };
    },
    "Editors for a file",
  ),

  command(
    ConfigureDefaultEditor,
    async ({ workspace }, { uri, editor }) => {
      const target = await workspace.require(State).target(uri);
      const resource = workspace.resource(target);
      const pattern = extOf(target) ? `*${extOf(target)}` : resource.mime;
      let chosen = editor;
      if (!chosen) {
        const t = await textsOf(workspace);
        const answer = await workspace.require(Workbench).ask({
          title: t("defaultEditor.title", "Default editor for '{pattern}'", { pattern }),
          choices: [
            ...editorsOf(resource).map((e) => ({ id: e.id, label: e.id })),
            { id: "cancel", label: t("dialog.cancel", "Cancel") },
          ],
        });
        if (answer.choice === "cancel") return cancelled;
        chosen = answer.choice;
      }
      if (!editorsOf(resource).some((e) => e.id === chosen))
        throw new Error(`${chosen} does not open ${target}`);
      const settings = workspace.require(Settings);
      const rest = parseAssociations(await settings.get(ASSOCIATIONS)).filter(
        ([p]) => p !== pattern,
      );
      settings.set(ASSOCIATIONS, [...rest, [pattern, chosen]].map((a) => a.join("=")).join(", "));
      return { pattern, editor: chosen };
    },
    "Configure Default Editor…",
  ),

  command(
    NewFile,
    async ({ workspace }, { uri, name }) => {
      const folder = await workspace.require(State).folder(uri);
      const t = await textsOf(workspace);
      const picked = await nameFor(workspace, name, t("newFile.title", "New File"), "untitled.md");
      if (!picked) return cancelled;
      const at = locate(workspace, childUri(folder, picked));
      if (await at.files.exists(at.path)) throw new Error(exists(t, at.uri));
      await at.files.write(at.path, []);
      at.resource.changed();
      await reveal(workspace, at.uri);
      await openEditor(workspace, at.uri);
      return { uri: at.uri };
    },
    "New File…",
  ),

  command(
    NewFolder,
    async ({ workspace }, { uri, name }) => {
      const folder = await workspace.require(State).folder(uri);
      const t = await textsOf(workspace);
      const picked = await nameFor(workspace, name, t("newFolder.title", "New Folder"), "folder");
      if (!picked) return cancelled;
      const at = locate(workspace, childUri(folder, picked));
      if (await at.files.exists(at.path)) throw new Error(exists(t, at.uri));
      await at.files.mkdir(at.path);
      at.resource.changed();
      await reveal(workspace, at.uri);
      return { uri: at.uri };
    },
    "New Folder…",
  ),

  command(
    Rename,
    async ({ workspace }, { uri, name }) => {
      const from = locate(workspace, await workspace.require(State).target(uri));
      const t = await textsOf(workspace);
      if (isRoot(from)) throw new Error(t("error.renameRoot", "A project's root is not renamed"));
      const title = t("rename.title", "Rename {name}", { name: from.name });
      const picked = await nameFor(workspace, name, title, from.name);
      if (!picked) return cancelled;
      if (picked === from.name) return { uri: from.uri };
      const to = locate(workspace, childUri(parentUri(from.uri), picked));
      if (await to.files.exists(to.path)) throw new Error(exists(t, to.uri));
      if (!(await from.files.move(from.path, to.path)))
        throw new Error(`Cannot rename ${from.uri}`);
      await followEditors(workspace, from.uri, to.uri);
      from.resource.changed();
      to.resource.changed();
      await reveal(workspace, to.uri);
      return { uri: to.uri };
    },
    "Rename…",
  ),

  command(
    Move,
    async ({ workspace }, { from, to }) => {
      const target = locate(workspace, to);
      if ((await kindOf(target)) === "directory") {
        const [moved] = await transfer(workspace, [from], target.uri, true, "skip");
        if (!moved) throw new Error(`${from} was not moved`);
        return { uri: moved };
      }
      const source = locate(workspace, from);
      if (source.resource.project !== target.resource.project) {
        const [moved] = await transfer(workspace, [from], parentUri(target.uri), true, "skip");
        if (!moved) throw new Error(`${from} was not moved`);
        return { uri: moved };
      }
      if (await target.files.exists(target.path)) throw new Error(`${target.uri} exists`);
      if (!(await source.files.move(source.path, target.path)))
        throw new Error(`Cannot move ${source.uri} to ${target.uri}`);
      await followEditors(workspace, source.uri, target.uri);
      source.resource.changed();
      target.resource.changed();
      return { uri: target.uri };
    },
    "Move",
  ),

  command(
    Delete,
    async ({ workspace }, { uri, uris, confirm }) => {
      const targets = await workspace.require(State).targets(uri, uris);
      const ask = confirm ?? (await workspace.require(Settings).get(CONFIRM_DELETE)) !== false;
      const t = await textsOf(workspace);
      if (ask) {
        const answer = await workspace.require(Workbench).ask({
          title:
            targets.length === 1
              ? t("delete.title", "Delete {name}?", { name: nameOf(targets[0] ?? "") })
              : t("delete.titleMany", "Delete {count} items?", { count: targets.length }),
          message: `${targets.join("\n")}\n\n${t("delete.message", "This cannot be undone.")}`,
          choices: [
            { id: "delete", label: t("delete.ok", "Delete"), variant: "destructive" },
            { id: "cancel", label: t("dialog.cancel", "Cancel") },
          ],
        });
        if (answer.choice !== "delete") return cancelled;
      }
      const deleted: string[] = [];
      for (const target of targets) {
        const at = locate(workspace, target);
        if (isRoot(at))
          throw new Error(
            t("error.deleteRoot", "{uri} is a project's root (Unmount it instead)", {
              uri: at.uri,
            }),
          );
        if (!(await at.files.remove(at.path))) throw new Error(`Cannot delete ${at.uri}`);
        await closeEditors(workspace, at.uri);
        at.resource.changed();
        deleted.push(at.uri);
      }
      const views = workspace.require(Views);
      for (const id of (await views.list()).filter(isExplorerId)) {
        const explorer = await views.get(id);
        const gone = (u: unknown) => deleted.some((d) => within(String(u), d));
        if (
          explorer &&
          (gone(explorer.fields.selected) || (explorer.fields.selection ?? []).some(gone))
        )
          await views.update(id, {
            selected: gone(explorer.fields.selected) ? "" : explorer.fields.selected,
            selection: (explorer.fields.selection ?? []).filter((u: string) => !gone(u)),
          });
      }
      return { deleted };
    },
    "Delete",
  ),

  command(
    Duplicate,
    async ({ workspace }, { uri }) => {
      const target = await workspace.require(State).target(uri);
      const [copy] = await transfer(workspace, [target], parentUri(target), false);
      if (!copy) throw new Error(`${target} was not duplicated`);
      await reveal(workspace, copy);
      return { uri: copy };
    },
    "Duplicate",
  ),

  command(
    Copy,
    async ({ workspace }, { uri, uris }) => {
      const state = workspace.require(State);
      const picked = await state.targets(uri, uris);
      state.clipboard = { uris: picked, cut: false };
      const t = await textsOf(workspace);
      workspace
        .require(Workbench)
        .notify("info", t("copied", "Copied {what}", { what: describe(t, picked) }));
      return { clipboard: picked };
    },
    "Copy",
  ),

  command(
    Cut,
    async ({ workspace }, { uri, uris }) => {
      const state = workspace.require(State);
      const picked = await state.targets(uri, uris);
      state.clipboard = { uris: picked, cut: true };
      const t = await textsOf(workspace);
      workspace
        .require(Workbench)
        .notify("info", t("cut", "Cut {what}", { what: describe(t, picked) }));
      return { clipboard: picked };
    },
    "Cut",
  ),

  command(
    Paste,
    async ({ workspace }, { uri, onClash }) => {
      const state = workspace.require(State);
      if (!state.clipboard)
        throw new Error(
          (await textsOf(workspace))("error.nothingToPaste", "Nothing to paste: copy or cut first"),
        );
      const folder = await state.folder(uri);
      const { uris, cut } = state.clipboard;
      const done = await transfer(workspace, uris, folder, cut, onClash);
      if (cut) state.clipboard = undefined;
      return { done };
    },
    "Paste",
  ),

  command(
    CopyTo,
    async ({ workspace }, { from, to, onClash }) => ({
      done: await transfer(workspace, from, to, false, onClash),
    }),
    "Copy to a folder",
  ),

  command(
    MoveTo,
    async ({ workspace }, { from, to, onClash }) => ({
      done: await transfer(workspace, from, to, true, onClash),
    }),
    "Move to a folder",
  ),

  command(
    Drop,
    async ({ workspace }, { from, to, op, onClash }) => {
      const folder = locate(workspace, to);
      const target = (await kindOf(folder)) === "directory" ? folder.uri : parentUri(folder.uri);
      const sameFolder = from.every((f) => parentUri(f) === target);
      let picked = op ?? (sameFolder ? "copy" : undefined);
      if (!picked) {
        const t = await textsOf(workspace);
        const answer = await workspace.require(Workbench).ask({
          title: t("drop.title", "Copy or move {what}?", { what: describe(t, from) }),
          message: t("drop.message", "Into {folder}", { folder: target }),
          choices: [
            { id: "copy", label: t("drop.copy", "Copy"), variant: "primary" },
            { id: "move", label: t("drop.move", "Move") },
            { id: "cancel", label: t("dialog.cancel", "Cancel") },
          ],
        });
        if (answer.choice !== "copy" && answer.choice !== "move") return cancelled;
        picked = answer.choice;
      }
      return { done: await transfer(workspace, from, target, picked === "move", onClash) };
    },
    "Drop",
  ),

  command(
    Refresh,
    async ({ workspace }) => {
      await refreshAll(workspace);
      return { ok: true as const };
    },
    "Refresh",
  ),

  command(
    CollapseAll,
    async ({ workspace }) => {
      const views = workspace.require(Views);
      const view = await views.get(workspace.require(State).lastExplorer);
      if (!view) await showExplorer(workspace);
      await views.update(view?.id ?? EXPLORER_VIEW, {
        expanded: [],
        closed: view?.params.root ? [view.params.root] : workspace.projects().map((p) => p.root),
      });
      return { ok: true as const };
    },
    "Collapse All",
  ),

  command(
    Reveal,
    async ({ workspace }, { uri }) => {
      await reveal(workspace, locate(workspace, uri).uri);
      return { ok: true as const };
    },
    "Reveal in Explorer",
  ),

  command(
    Upload,
    async ({ workspace }, { uri, files }) => {
      const folder = await workspace.require(State).folder(uri);
      const uris: string[] = [];
      for (const file of files) {
        const target = childUri(folder, file.name);
        await workspace.resource(target).require(FileContent).write(fromBase64(file.base64));
        uris.push(target);
      }
      if (uris[0]) await reveal(workspace, uris[0]);
      return { uris };
    },
    "Upload Files…",
  ),

  command(
    Download,
    async ({ workspace }, { uri }) => {
      const target = await workspace.require(State).target(uri);
      const at = locate(workspace, target);
      if ((await kindOf(at)) !== "file") throw new Error(`Not a file: ${target}`);
      const bytes = await workspace.resource(target).require(FileContent).bytes();
      return { name: nameOf(target), base64: toBase64(bytes ?? new Uint8Array()) };
    },
    "Download",
  ),

  command(
    CopyPath,
    async ({ workspace }, { uri }) => {
      const target = await workspace.require(State).target(uri);
      const t = await textsOf(workspace);
      workspace.require(Workbench).notify("info", t("path", "Path: {uri}", { uri: target }));
      return { uri: target };
    },
    "Copy Path",
  ),

  command(
    Properties,
    async ({ workspace }, { uri }) => {
      const state = workspace.require(State);
      if (uri) {
        await reveal(workspace, uri);
        state.active = state.lastView; // the file named, not the editor in front
      }
      const views = workspace.require(Views);
      // An open panel is not loaded again by open: it shows the selection reveal just made.
      if (await views.get(PROPERTIES_VIEW)) await views.reload(PROPERTIES_VIEW);
      const surfaceId = await views.open({ id: PROPERTIES_VIEW, type: PROPERTIES_TYPE });
      workspace.require(Workbench).focus(surfaceId);
      return { surfaceId };
    },
    "Properties",
  ),

  command(
    NewExplorer,
    async ({ workspace }, { uri }) => ({
      surfaceId: await openExplorer(workspace, await workspace.require(State).folder(uri)),
    }),
    "New Explorer",
  ),

  command(
    NewPanel,
    async ({ workspace }, { uri }) => {
      const folder = uri ? locate(workspace, uri).uri : (workspace.projects()[0]?.root ?? "");
      return { surfaceId: await openPanel(workspace, folder) };
    },
    "New File Panel",
  ),

  command(
    OpenPanel,
    async ({ workspace }, { uri }) => ({
      surfaceId: await openPanel(workspace, await workspace.require(State).folder(uri)),
    }),
    "Open in File Panel",
  ),

  command(
    Mount,
    async ({ workspace, runtime }, { name, backend, root, handle, title, mountPoint }) => {
      if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(name ?? ""))
        throw new Error(`Mount: a project name of a-z, 0-9 and "-", please (not "${name}")`);
      if (workspace.projects().some((p) => p.name === name))
        throw new Error(`"${name}" is mounted`);
      const at = mountPointOf(mountPoint ?? name);
      const taken = workspace.projects().find((p) => p.mountPoint === at);
      if (taken) throw new Error(`"${at}" is the mount point of ${taken.title}`);
      await runtime.addProject({
        name,
        ...(title ? { title } : {}),
        ...(mountPoint ? { mountPoint: at } : {}),
        // a database's tables are the mount's own, as a declared project's are (its id)
        files: {
          backend,
          ...(root || backend === "sqlite" ? { root: root || name } : {}),
          ...(handle ? { handle } : {}),
        },
      });
      await refreshAll(workspace);
      return { projects: workspace.projects().map((p) => p.name) };
    },
    "Mount a project",
  ),

  command(
    EditMount,
    async ({ workspace, runtime }, { name, title, mountPoint }) => {
      const before = workspace.project(name);
      const at = mountPoint === undefined ? before.mountPoint : mountPointOf(mountPoint);
      const from = before.root;
      await runtime.updateProject(name, {
        ...(title === undefined ? {} : { title: title.trim() || name }),
        ...(mountPoint === undefined ? {} : { mountPoint: at }),
      });
      const after = workspace.project(name);
      if (after.root !== from) {
        // what showed the old URIs: explorers keep their state under the new root, editors
        // follow, panels and explorers on a folder inside it close
        const views = workspace.require(Views);
        const moved = (u: unknown) =>
          typeof u === "string" && within(u, from) ? after.root + u.slice(from.length) : u;
        for (const id of await views.list()) {
          const view = await views.get(id);
          if (!view) continue;
          if (id === EXPLORER_VIEW)
            await views.update(id, {
              selected: moved(view.fields.selected),
              selection: (view.fields.selection ?? []).map(moved),
              folder: moved(view.fields.folder),
              expanded: (view.fields.expanded ?? []).map(moved),
              closed: (view.fields.closed ?? []).map(moved),
            });
          else if (within(String(view.fields.folder ?? view.params.root), from)) views.close(id);
        }
        await followEditors(workspace, from, after.root);
      }
      await refreshAll(workspace);
      return { name, title: after.title, mountPoint: after.mountPoint };
    },
    "Edit Mount",
  ),

  command(
    Unmount,
    async ({ workspace, runtime }, { name: given, uri, confirm = true }) => {
      const name = given ?? (uri ? workspace.resource(uri).project.name : "");
      if (!workspace.projects().some((p) => p.name === name))
        throw new Error(`No project "${name}"`);
      if (confirm) {
        const t = await textsOf(workspace);
        const answer = await workspace.require(Workbench).ask({
          title: t("unmount.title", "Unmount {name}?", { name }),
          message: t(
            "unmount.message",
            "Its files stay in their storage; it leaves this workspace.",
          ),
          choices: [
            { id: "unmount", label: t("unmount.ok", "Unmount"), variant: "destructive" },
            { id: "cancel", label: t("dialog.cancel", "Cancel") },
          ],
        });
        if (answer.choice !== "unmount")
          return { projects: workspace.projects().map((p) => p.name) };
      }
      const mounted = workspace.project(name).root;
      await closeEditors(workspace, mounted);
      await runtime.removeProject(name);
      const views = workspace.require(Views);
      for (const id of await views.list()) {
        const view = await views.get(id);
        if (within(String(view?.fields.folder ?? view?.params.root), mounted)) views.close(id);
      }
      await refreshAll(workspace);
      return { projects: workspace.projects().map((p) => p.name) };
    },
    "Unmount",
  ),
];

const extOf = (uri: string) => {
  const name = nameOf(uri);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot) : "";
};

const describe = (t: Translate, uris: string[]) =>
  uris.length === 1 ? (uris[0] ?? "") : t("items", "{count} items", { count: uris.length });

const exists = (t: Translate, uri: string) => t("error.exists", "{uri} exists", { uri });

/** A new file panel on `folder`: `panel-<n>`, n one more than the highest open. */
async function openPanel(workspace: Workspace, folder: string) {
  const views = workspace.require(Views);
  const n =
    Math.max(0, ...(await views.list()).map((id) => Number(id.match(/^panel-(\d+)$/)?.[1] ?? 0))) +
    1;
  const id = `panel-${n}`;
  workspace.require(State).lastView = id;
  return views.open({ id, type: PANEL_TYPE, params: { folder } });
}
