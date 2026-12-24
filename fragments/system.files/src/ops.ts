// What the files commands do to files, over `ProjectFiles` (a real FilesApi per project):
// locating a URI, free names, copying and moving entries within a project or across projects
// (streamed), and keeping the open editors in step with a move or a delete.
//
// Source: statewalker-platform apps/files fragments/system.files/client/commands.ts (copy-to, move-to,
// clashes, free names, a folder never into itself, open tabs following) and packages/files.core
// (the composite's cross-mount copy). Simplified: one dialog per clash (no "apply to all").

import type { CommandScope, Ctx, Resource, ResourceAccess } from "@statewalker/core.sdk";
import {
  Access,
  childUri,
  nameOf,
  parentUri,
  Views,
  Workspace,
  within,
} from "@statewalker/core.sdk";
import { Editor } from "@statewalker/core.sdk/a2ui";
import { AuthError } from "@statewalker/core.sdk/access";
import { type DialogSpec, Workbench } from "@statewalker/system.workbench/api";
import type { FilesApi } from "@statewalker/webrun-files";
import { FilteredFilesApi, GuardedFilesApi } from "@statewalker/webrun-files-composite";
import { type FileMove, FileMoves, type FileMovesApi, type OnClash, ProjectFiles } from "./api.js";
import { Refusal, resourceAt } from "./failures.js";

export { childUri, nameOf, parentUri, within };

export interface Located {
  uri: string;
  resource: Resource;
  files: FilesApi;
  /** "/" for a project's root, else "/docs/a.md". */
  path: string;
  /** The last segment, or the project's name for its root. */
  name: string;
}

/** Where a files operation acts: the workspace (the runtime's own work), or a command's scope,
 * whose caller's path rules then hold in the storage itself (statewalker-root#740). */
export type Acting = Workspace | CommandScope;

export const workspaceOf = (at: Acting): Workspace => (at instanceof Workspace ? at : at.workspace);

/** Per guarded FilesApi: what throws the runtime's 403 when its caller may not remove a path,
 * checked before a move across projects writes anything (#249). */
const removable = new WeakMap<FilesApi, (path: string) => Promise<void>>();

/** Per compiled rules (one per caller, cached by the runtime), per FilesApi: the guarded one. */
const guardedFiles = new WeakMap<(uri: string) => ResourceAccess, WeakMap<FilesApi, FilesApi>>();

/** A project's FilesApi as its caller may reach it: a hidden path is missing (listings skip it,
 * reads find nothing); writing, removing or moving under a read-only one is refused by `assert`
 * (the runtime's 403). */
function guard(
  files: FilesApi,
  root: string,
  access: (uri: string) => ResourceAccess,
  assertWrite: (uri: string) => void,
): FilesApi {
  let byFiles = guardedFiles.get(access);
  if (!byFiles) {
    byFiles = new WeakMap();
    guardedFiles.set(access, byFiles);
  }
  let out = byFiles.get(files);
  if (!out) {
    // the path is a name as it is: what an address reads otherwise is escaped
    const uriOf = (path: string) =>
      path === "/" ? root : root + path.replace(/[%#?]/g, encodeURIComponent);
    const guarded = new GuardedFilesApi(
      new FilteredFilesApi(files, (path) => access(uriOf(path)) !== "hidden"),
      [
        {
          operations: ["write", "mkdir", "remove", "move"],
          check: (path) => {
            assertWrite(uriOf(path));
            return true;
          },
        },
      ],
    );
    out = folderSafe(guarded, files, (path) => {
      const a = access(uriOf(path));
      return { hidden: a === "hidden", writable: a === "write" || a === "admin" };
    });
    byFiles.set(files, out);
  }
  return out;
}

/** A folder's own copy, move and remove act on everything under it, hidden and read-only
 * entries too. For a caller with hidden entries there, a copy takes only what they see (entry by
 * entry); with any entry they may not write (hidden or read-only), a move or a remove is refused:
 * it would delete what they may not change, or move it to paths the rules no longer name. */
function folderSafe(
  guarded: FilesApi,
  raw: FilesApi,
  at: (path: string) => { hidden: boolean; writable: boolean },
): FilesApi {
  const isFolder = async (path: string) => (await raw.stats(path))?.kind === "directory";
  const holds = async (
    path: string,
    test: (entry: { hidden: boolean; writable: boolean }) => boolean,
  ) => {
    for await (const e of raw.list(path, { recursive: true })) if (test(at(e.path))) return true;
    return false;
  };
  const holdsHidden = (path: string) => holds(path, (e) => e.hidden);
  const holdsLocked = (path: string) => holds(path, (e) => !e.writable);
  const refuse = (path: string) => {
    throw new AuthError(403, `${path} holds entries you may not change`);
  };
  /** A copy or a move onto an existing folder merges into it: refused when that folder holds an
   * entry they may not change (hidden or read-only), which the merge could overwrite. */
  const intoSafe = async (to: string) => {
    if ((await isFolder(to)) && (await holdsLocked(to))) refuse(to);
  };
  const proxy = new Proxy(guarded, {
    get(target, key, receiver) {
      if (key === "copy")
        return async (from: string, to: string) => {
          // a folder copied onto a folder merges into it: what is there they may not change stays
          await intoSafe(to);
          if (!(await isFolder(from)) || !(await holdsHidden(from))) return target.copy(from, to);
          await target.mkdir(to);
          for await (const e of target.list(from, { recursive: true })) {
            const at = `${to}${e.path.slice(from === "/" ? 0 : from.length)}`;
            if (e.kind === "directory") await target.mkdir(at);
            else await target.write(at, target.read(e.path));
          }
          return true;
        };
      if (key === "move" || key === "remove")
        return async (path: string, ...rest: string[]) => {
          if ((await isFolder(path)) && (await holdsLocked(path))) refuse(path);
          if (key === "move" && rest[0] !== undefined) await intoSafe(rest[0]);
          return (target[key] as (...a: string[]) => Promise<boolean>)(path, ...rest);
        };
      return Reflect.get(target, key, receiver);
    },
  });
  removable.set(proxy, async (path) => {
    if (!at(path).writable) throw new AuthError(403, `You may not change ${path}`);
    if ((await isFolder(path)) && (await holdsLocked(path))) refuse(path);
  });
  return proxy;
}

/** Throws the runtime's 403 when `l`'s caller may not remove it: it, or an entry under it, is
 * one they may not write. Nothing to check without a caller. */
async function assertRemovable(l: Located) {
  await removable.get(l.files)?.(l.path);
}

/** `files`, the FilesApi of the mount at `root`, as `caller` may reach it (`guard`). */
export function callerFiles(
  workspace: Workspace,
  files: FilesApi,
  root: string,
  caller: string,
): FilesApi {
  const access = workspace.require(Access);
  return guard(files, root, access.of({ caller }), (uri) =>
    access.assert(uri, "write", { caller }),
  );
}

/** Asks the caller's person (the workbench's dialog); refused (`unavailable`) when no page can
 * show it: a caller with no page passes the answer as an argument. */
export async function ask(ctx: Ctx, spec: DialogSpec) {
  try {
    return await ctx.get(Workbench).ask(spec);
  } catch (e) {
    if (e instanceof Error && e.message.startsWith("unavailable"))
      throw new Refusal(
        "unavailable",
        { title: spec.title },
        'unavailable: no page to ask "{title}"',
      );
    throw e;
  }
}

/** A resource URI's project, FilesApi and path. A trailing slash is dropped. Given a command's
 * scope with a caller, the FilesApi is the caller's (`guard`). */
export function locate(at: Acting, uri: string): Located {
  const workspace = workspaceOf(at);
  const resource = resourceAt(workspace, uri.replace(/\/+$/, ""));
  const files = resource.mount.require(ProjectFiles).files;
  const caller = at instanceof Workspace ? undefined : at.caller;
  return {
    uri: resource.path ? resource.uri : resource.mount.root,
    resource,
    files: caller
      ? guard(files, resource.mount.root, workspace.require(Access).of({ caller }), (uri) =>
          workspace.require(Access).assert(uri, "write", { caller }),
        )
      : files,
    path: `/${resource.path}`,
    name: resource.path.split("/").pop() || resource.mount.name,
  };
}

export const isRoot = (l: Located) => l.path === "/";

export async function kindOf(l: Located): Promise<"file" | "directory" | undefined> {
  if (isRoot(l)) return "directory";
  return (await l.files.stats(l.path))?.kind;
}

/** `name`, else "name copy", "name copy 2", … : the first not taken in `folder`. */
export async function freeName(at: Acting, folder: string, name: string) {
  const dot = name.lastIndexOf(".");
  const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  for (let i = 0; ; i++) {
    const candidate = i === 0 ? name : `${base} copy${i > 1 ? ` ${i}` : ""}${ext}`;
    const { files, path } = locate(at, childUri(folder, candidate));
    if (!(await files.exists(path))) return candidate;
  }
}

/** The ids of the open editors of `uri` and of everything under it. */
async function editorsOf(workspace: Workspace, uri: string) {
  const own = `editor:${uri}`;
  return (await workspace.require(Views).list()).filter(
    (id) => id === own || id.startsWith(`${own}#`) || id.startsWith(`${own}/`),
  );
}

/** Closes the editors of `uri` and of everything under it. */
export async function closeEditors(workspace: Workspace, uri: string) {
  const views = workspace.require(Views);
  for (const id of await editorsOf(workspace, uri)) views.close(id);
}

/** The editors of a moved entry follow it: each closes and opens again at the new URI. */
export async function followEditors(workspace: Workspace, from: string, to: string) {
  const views = workspace.require(Views);
  for (const id of await editorsOf(workspace, from)) {
    views.close(id);
    const moved = id.slice("editor:".length).replace(from, to).replace(/#.*$/, "");
    const ref = await workspace
      .resource(moved)
      .view(Editor)
      .open()
      .catch(() => undefined);
    if (ref) await views.open(ref);
  }
}

/** Tells the fragments that asked (`FileMoves`) what the caller moved. */
export async function tellMoved(ctx: Ctx, moves: readonly FileMove[]) {
  if (!moves.length) return;
  const { workspace } = ctx;
  for (const provider of workspace.registry.match(workspace, FileMoves.id))
    try {
      await (provider.create(workspace) as FileMovesApi).moved(moves, ctx);
    } catch (e) {
      console.error(`${provider.source}: did not follow the moved files:`, e);
    }
}

/** Every file and folder under a folder, deepest last (folders before their files). */
async function* walk(files: FilesApi, path: string) {
  for await (const e of files.list(path, { recursive: true })) yield e;
}

/** Copies an entry to another FilesApi (or the same one, where its own `copy` is used). */
async function copyEntry(from: Located, to: Located, kind: "file" | "directory") {
  if (from.files === to.files) {
    if (!(await from.files.copy(from.path, to.path)))
      throw new Refusal(
        "cannot-copy",
        { from: from.uri, to: to.uri },
        "Cannot copy {from} to {to}",
      );
    return;
  }
  if (kind === "file") {
    await to.files.write(to.path, from.files.read(from.path));
    return;
  }
  await to.files.mkdir(to.path);
  for await (const e of walk(from.files, from.path)) {
    const target = `${to.path}${e.path.slice(from.path === "/" ? 0 : from.path.length)}`;
    if (e.kind === "directory") await to.files.mkdir(target);
    else await to.files.write(target, from.files.read(e.path));
  }
}

/**
 * Copies or moves each entry of `from` into the folder `to`. Returns the URIs written. A name
 * taken in `to` is `onClash`'s, or asked; a copy into its own folder takes a free name; a move
 * into its own folder does nothing; a folder never goes into itself.
 */
export async function transfer(
  at: Ctx,
  sources: string[],
  to: string,
  move: boolean,
  onClash?: OnClash,
): Promise<string[]> {
  const { workspace } = at;
  const t = at.t;
  const folder = locate(at, to);
  if ((await kindOf(folder)) !== "directory")
    throw new Refusal("not-a-folder", { uri: to }, "{uri} is not a folder");
  const done: string[] = [];
  const moves: FileMove[] = [];
  try {
    for (const uri of sources) {
      const from = locate(at, uri);
      if (isRoot(from))
        throw new Refusal("move-root", { uri: from.uri }, "{uri} is a project's root");
      const kind = await kindOf(from);
      if (!kind) throw new Refusal("not-found", { uri: from.uri }, "No {uri}");
      const sameProject = from.resource.mount === folder.resource.mount;
      if (kind === "directory" && sameProject && `${folder.path}/`.startsWith(`${from.path}/`))
        throw new Refusal("into-itself", { name: from.name }, "Cannot put {name} inside itself");
      // across projects a move is a copy, then a remove: refused before the copy writes anything
      if (move && !sameProject) await assertRemovable(from);
      let name = from.name;
      if (parentUri(from.uri) === folder.uri) {
        if (move) continue;
        name = await freeName(at, folder.uri, name);
      }
      let target = locate(at, childUri(folder.uri, name));
      if (await target.files.exists(target.path)) {
        const choice =
          onClash ??
          ((
            await ask(at, {
              title: await t("clash.title", '"{name}" exists', { name }),
              message: await t(
                "clash.message",
                '{folder} already has "{name}". Replace it, keep both, or skip {uri}?',
                { folder: folder.uri, name, uri: from.uri },
              ),
              choices: [
                {
                  id: "replace",
                  label: await t("clash.replace", "Replace"),
                  variant: "destructive",
                },
                { id: "keep", label: await t("clash.keep", "Keep Both"), variant: "primary" },
                { id: "skip", label: await t("clash.skip", "Skip") },
              ],
            })
          ).choice as OnClash | "cancel");
        if (choice === "skip" || choice === "cancel") continue;
        if (choice === "keep")
          target = locate(at, childUri(folder.uri, await freeName(at, folder.uri, name)));
        else {
          await target.files.remove(target.path);
          await closeEditors(workspace, target.uri);
        }
      }
      if (move && sameProject) {
        if (!(await from.files.move(from.path, target.path)))
          throw new Refusal(
            "cannot-move",
            { from: from.uri, to: target.uri },
            "Cannot move {from} to {to}",
          );
      } else {
        await copyEntry(from, target, kind);
        if (move) await from.files.remove(from.path);
      }
      if (move) await followEditors(workspace, from.uri, target.uri);
      from.resource.changed();
      target.resource.changed();
      done.push(target.uri);
      if (move) moves.push({ from: from.uri, to: target.uri });
    }
  } finally {
    // those moved before one that failed did move
    await tellMoved(at, moves);
  }
  return done;
}
