// The operations on files: apps/files' files commands, run by the explorer's menus and keys, the
// views' buttons, the JSON API and agents alike. Each works through `ProjectFiles` (ops.ts), asks
// through the workbench's dialogs only when an answer was not given as an argument, and tells the
// workspace what changed, which reloads the views showing it. A command with no `uri` takes the
// `FileSelection` (the explorer provides it); a new or renamed entry is revealed there.

import {
  Access,
  command,
  fromBase64,
  mountPointOf,
  parseUri,
  Settings,
  toBase64,
  type Workspace,
} from "@statewalker/core.kernel";
import { L10n, type Translate } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import {
  ConfigureDefaultEditor,
  Copy,
  CopyPath,
  CopyTo,
  Cut,
  Delete,
  Download,
  Duplicate,
  EditMount,
  EditorsFor,
  ID as FILES,
  FileContent,
  FileSelection,
  Mount,
  Move,
  MoveTo,
  NewFile,
  NewFolder,
  OpenFile,
  OpenResource,
  OpenWith,
  Paste,
  Rename,
  Unmount,
  Upload,
  ViewsOf,
} from "./api.js";
import {
  ASSOCIATIONS,
  defaultEditor,
  editorChoices,
  editorName,
  editorsOf,
  openEditor,
  openRendition,
  parseAssociations,
} from "./editors.js";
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
} from "./ops.js";

export const CONFIRM_DELETE = `${FILES}/confirm-delete`;
const cancelled = { cancelled: true as const };
const textsOf = (workspace: Workspace) => workspace.require(L10n).translator(FILES);

/** Copy's and Cut's entries, per workspace (in memory: a runtime put to sleep forgets them). */
const clipboards = new WeakMap<Workspace, { uris: string[]; cut: boolean }>();

const selectionOf = (workspace: Workspace) => workspace.get(FileSelection);

/** `uri`, else the selection's first entry; throws when there is none. */
async function targetOf(workspace: Workspace, uri: string | undefined): Promise<string> {
  const picked = uri ?? (await selectionOf(workspace)?.selection())?.[0];
  if (!picked) throw new Error("Select a file or folder first");
  return picked;
}

/** `uris`, else [`uri`], else the selection. */
async function targetsOf(workspace: Workspace, uri?: string, uris?: string[]): Promise<string[]> {
  const picked = uris?.length
    ? uris
    : uri
      ? [uri]
      : ((await selectionOf(workspace)?.selection()) ?? []);
  if (!picked.length) throw new Error("Select a file or folder first");
  return picked;
}

/** Where new entries go: the folder `uri` (or its parent when it is a file), else the
 * selection's, else the selection's own folder (a panel's), else the first project's root. */
async function folderOf(workspace: Workspace, uri?: string): Promise<string> {
  const selection = selectionOf(workspace);
  const picked = uri ?? (await selection?.selection())?.[0];
  if (!picked) {
    const folder = await selection?.folder();
    if (folder) return folder;
    const first = workspace.projects()[0];
    if (!first) throw new Error("No project to create in");
    return first.root;
  }
  const at = locate(workspace, picked);
  return (await kindOf(at)) === "directory" ? at.uri : parentUri(at.uri);
}

/** Shows `uri` where the person picks files, if anything shows them. */
const reveal = (workspace: Workspace, uri: string) => selectionOf(workspace)?.reveal(uri);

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

const extOf = (uri: string) => {
  const name = nameOf(uri);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot) : "";
};

const describe = (t: Translate, uris: string[]) =>
  uris.length === 1 ? (uris[0] ?? "") : t("items", "{count} items", { count: uris.length });

const exists = (t: Translate, uri: string) => t("error.exists", "{uri} exists", { uri });

export const operations = () => [
  command(
    OpenResource,
    async (scope, { uri, editor, reveal: show = true }) => {
      const { workspace } = scope;
      if (uri && parseUri(uri).kind === "view")
        return { surfaceId: await openRendition(workspace, uri) };
      const target = await targetOf(workspace, uri);
      const at = locate(scope, target);
      const kind = await kindOf(at);
      if (!kind) throw new Error(`No ${at.uri}`);
      if (kind === "directory") return { surfaceId: (await reveal(workspace, at.uri)) ?? "" };
      const surfaceId = await openEditor(workspace, at.uri, editor);
      if (show) await reveal(workspace, at.uri);
      return { surfaceId };
    },
    "Open",
  ),

  command(
    OpenWith,
    async (scope, { uri, editor }) => {
      const { workspace, runtime } = scope;
      const target = await targetOf(workspace, uri);
      const resource = workspace.resource(target);
      let chosen = editor;
      if (!chosen) {
        const t = await textsOf(workspace);
        const def = await defaultEditor(workspace, resource);
        const answer = await workspace.require(Workbench).ask({
          title: t("openWith.title", "Open {name} with…", { name: nameOf(target) }),
          choices: [
            ...(await Promise.all(
              editorsOf(resource).map(async (e) => {
                const name = await editorName(workspace, e);
                return {
                  id: e.id,
                  label:
                    e.id === def
                      ? t("openWith.default", "{editor} (default)", { editor: name })
                      : name,
                  variant: e.id === def ? ("primary" as const) : ("default" as const),
                };
              }),
            )),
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
    async (scope, { path }) => {
      const { workspace, runtime } = scope;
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
    ViewsOf,
    async ({ workspace }, { uri }) => ({ views: workspace.resource(uri).views() }),
    "Views of a file",
  ),

  command(
    EditorsFor,
    async (scope, { uri }) => {
      const { workspace } = scope;
      const resource = workspace.resource(uri);
      const def = await defaultEditor(workspace, resource);
      return {
        editors: await Promise.all(
          editorsOf(resource).map(async (e) => ({
            id: e.id,
            name: await editorName(workspace, e),
            source: e.source,
            default: e.id === def,
          })),
        ),
      };
    },
    "Editors for a file",
  ),

  command(
    ConfigureDefaultEditor,
    async (scope, { uri, editor }) => {
      const { workspace } = scope;
      const target = await targetOf(workspace, uri);
      const resource = workspace.resource(target);
      const pattern = extOf(target) ? `*${extOf(target)}` : resource.mime;
      let chosen = editor;
      if (!chosen) {
        const t = await textsOf(workspace);
        const answer = await workspace.require(Workbench).ask({
          title: t("defaultEditor.title", "Default editor for '{pattern}'", { pattern }),
          choices: [
            ...(await editorChoices(workspace, resource)).map((e) => ({
              id: e.value,
              label: e.label,
            })),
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
    async (scope, { uri, name }) => {
      const { workspace } = scope;
      const folder = await folderOf(workspace, uri);
      const t = await textsOf(workspace);
      const picked = await nameFor(workspace, name, t("newFile.title", "New File"), "untitled.md");
      if (!picked) return cancelled;
      const at = locate(scope, childUri(folder, picked));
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
    async (scope, { uri, name }) => {
      const { workspace } = scope;
      const folder = await folderOf(workspace, uri);
      const t = await textsOf(workspace);
      const picked = await nameFor(workspace, name, t("newFolder.title", "New Folder"), "folder");
      if (!picked) return cancelled;
      const at = locate(scope, childUri(folder, picked));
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
    async (scope, { uri, name }) => {
      const { workspace } = scope;
      const from = locate(scope, await targetOf(workspace, uri));
      const t = await textsOf(workspace);
      if (isRoot(from)) throw new Error(t("error.renameRoot", "A project's root is not renamed"));
      const title = t("rename.title", "Rename {name}", { name: from.name });
      const picked = await nameFor(workspace, name, title, from.name);
      if (!picked) return cancelled;
      if (picked === from.name) return { uri: from.uri };
      const to = locate(scope, childUri(parentUri(from.uri), picked));
      if (await to.files.exists(to.path)) throw new Error(exists(t, to.uri));
      if (!(await from.files.move(from.path, to.path)))
        throw new Error(`Cannot rename ${from.uri}`);
      await followEditors(workspace, from.uri, to.uri);
      from.resource.changed();
      to.resource.changed();
      await selectionOf(workspace)?.moved(from.uri, to.uri);
      await reveal(workspace, to.uri);
      return { uri: to.uri };
    },
    "Rename…",
  ),

  command(
    Move,
    async (scope, { from, to }) => {
      const { workspace } = scope;
      const target = locate(scope, to);
      if ((await kindOf(target)) === "directory") {
        const [moved] = await transfer(scope, [from], target.uri, true, "skip");
        if (!moved) throw new Error(`${from} was not moved`);
        return { uri: moved };
      }
      const source = locate(scope, from);
      if (source.resource.project !== target.resource.project) {
        const [moved] = await transfer(scope, [from], parentUri(target.uri), true, "skip");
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
    async (scope, { uri, uris, confirm }) => {
      const { workspace } = scope;
      const targets = await targetsOf(workspace, uri, uris);
      // the first target's settings: a project's manifest may turn the confirmation off
      const settings = targets[0]
        ? workspace.resource(targets[0]).require(Settings)
        : workspace.require(Settings);
      const ask = confirm ?? (await settings.get(CONFIRM_DELETE)) !== false;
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
        const at = locate(scope, target);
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
      await selectionOf(workspace)?.removed(deleted);
      return { deleted };
    },
    "Delete",
  ),

  command(
    Duplicate,
    async (scope, { uri }) => {
      const { workspace } = scope;
      const target = await targetOf(workspace, uri);
      const [copy] = await transfer(scope, [target], parentUri(target), false);
      if (!copy) throw new Error(`${target} was not duplicated`);
      await reveal(workspace, copy);
      return { uri: copy };
    },
    "Duplicate",
  ),

  command(
    Copy,
    async (scope, { uri, uris }) => {
      const { workspace } = scope;
      const picked = await targetsOf(workspace, uri, uris);
      clipboards.set(workspace, { uris: picked, cut: false });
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
    async (scope, { uri, uris }) => {
      const { workspace } = scope;
      const picked = await targetsOf(workspace, uri, uris);
      clipboards.set(workspace, { uris: picked, cut: true });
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
    async (scope, { uri, onClash }) => {
      const { workspace } = scope;
      const clipboard = clipboards.get(workspace);
      if (!clipboard)
        throw new Error(
          (await textsOf(workspace))("error.nothingToPaste", "Nothing to paste: copy or cut first"),
        );
      const folder = await folderOf(workspace, uri);
      const done = await transfer(scope, clipboard.uris, folder, clipboard.cut, onClash);
      if (clipboard.cut) clipboards.delete(workspace);
      return { done };
    },
    "Paste",
  ),

  command(
    CopyTo,
    async (scope, { from, to, onClash }) => ({
      done: await transfer(scope, from, to, false, onClash),
    }),
    "Copy to a folder",
  ),

  command(
    MoveTo,
    async (scope, { from, to, onClash }) => ({
      done: await transfer(scope, from, to, true, onClash),
    }),
    "Move to a folder",
  ),

  command(
    Upload,
    async (scope, { uri, files }) => {
      const { workspace } = scope;
      const folder = await folderOf(workspace, uri);
      const uris: string[] = [];
      for (const file of files) {
        const target = childUri(folder, file.name);
        workspace.require(Access).assert(target, "write", scope);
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
    async (scope, { uri }) => {
      const { workspace } = scope;
      const target = await targetOf(workspace, uri);
      const at = locate(scope, target);
      if ((await kindOf(at)) !== "file") throw new Error(`Not a file: ${target}`);
      const bytes = await workspace.resource(target).require(FileContent).bytes();
      return { name: nameOf(target), base64: toBase64(bytes ?? new Uint8Array()) };
    },
    "Download",
  ),

  command(
    CopyPath,
    async (scope, { uri }) => {
      const { workspace } = scope;
      const target = await targetOf(workspace, uri);
      const t = await textsOf(workspace);
      workspace.require(Workbench).notify("info", t("path", "Path: {uri}", { uri: target }));
      return { uri: target };
    },
    "Copy Path",
  ),

  command(
    Mount,
    async (scope, { name, backend, root, handle, title, mountPoint }) => {
      const { workspace, runtime } = scope;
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
      await selectionOf(workspace)?.refresh();
      return { projects: workspace.projects().map((p) => p.name) };
    },
    "Mount a project",
  ),

  command(
    EditMount,
    async (scope, { name, title, mountPoint }) => {
      const { workspace, runtime } = scope;
      const before = workspace.project(name);
      const at = mountPoint === undefined ? before.mountPoint : mountPointOf(mountPoint);
      const from = before.root;
      await runtime.updateProject(name, {
        ...(title === undefined ? {} : { title: title.trim() || name }),
        ...(mountPoint === undefined ? {} : { mountPoint: at }),
      });
      const after = workspace.project(name);
      if (after.root !== from) {
        await selectionOf(workspace)?.moved(from, after.root);
        await followEditors(workspace, from, after.root);
      }
      await selectionOf(workspace)?.refresh();
      return { name, title: after.title, mountPoint: after.mountPoint };
    },
    "Edit Mount",
  ),

  command(
    Unmount,
    async (scope, { name: given, uri, confirm = true }) => {
      const { workspace, runtime } = scope;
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
      await selectionOf(workspace)?.removed([mounted]);
      await selectionOf(workspace)?.refresh();
      return { projects: workspace.projects().map((p) => p.name) };
    },
    "Unmount",
  ),
];
