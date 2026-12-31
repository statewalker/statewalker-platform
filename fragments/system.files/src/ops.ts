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
  uriPath,
  Workspace,
  within,
} from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { type DialogAnswer, type DialogSpec, Workbench } from "@statewalker/system.workbench/api";
import type { FilesApi } from "@statewalker/webrun-files";
import { FilteredFilesApi, GuardedFilesApi } from "@statewalker/webrun-files-composite";
import { type OnClash, ProjectFiles } from "./api.js";
import { closeEditors, followEditors } from "./editors.js";
import { Refusal, resourceAt } from "./failures.js";
import { movesOf } from "./moves.js";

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
export type Acting = Workspace | Pick<CommandScope, "workspace" | "caller">;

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
    const uriOf = (path: string) => (path === "/" ? root : root + uriPath(path));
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
    try {
      for await (const e of raw.list(path, { recursive: true })) if (test(at(e.path))) return true;
    } catch (e) {
      // a disk's folder that cannot be read: alone, it lists nothing. Nothing is known in it, and
      // the disk decides what may be done to it. A storage out of reach fails here again
      for await (const _ of raw.list(path)) throw e;
    }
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

/** The choice that an accepted question stands for, when the dialog fits one asked in band: yes or
 * no, with at most plain texts to fill. */
function inBand({ inputs = [], choices }: DialogSpec): string | undefined {
  const plain = inputs.every((i) => (i.type ?? "text") === "text");
  const yes = (choices ?? [{ id: "ok" }]).filter((c) => c.id !== "cancel");
  return plain && yes.length === 1 ? yes[0]?.id : undefined;
}

/** Asks the caller's person: in band when the call's client answers that way (an MCP client's input
 * request) and the question fits there, else in the workbench's dialog. Refused (`unavailable`) when
 * no page can show it: a caller with no page passes the answer as an argument. */
export async function ask(ctx: Ctx, spec: DialogSpec): Promise<DialogAnswer> {
  const yes = ctx.ask && inBand(spec);
  if (ctx.ask && yes) {
    const { title, message, problem, inputs = [] } = spec;
    const answer = await ctx.ask({
      title,
      message: [problem, message].filter(Boolean).join("\n\n"),
      ...(inputs.length ? { fields: inputs.map((i) => i.label) } : {}),
    });
    if (!answer.accepted) return { choice: "cancel", values: {} };
    const { values } = answer;
    return {
      choice: yes,
      values: Object.fromEntries(inputs.map((i) => [i.name, values[i.label] ?? ""])),
    };
  }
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

/** `name`, else "name copy", "name copy 2", … : the first not taken in `folder`, nor one of
 * `given`. */
export async function freeName(
  at: Acting,
  folder: string,
  name: string,
  given?: ReadonlySet<string>,
) {
  const dot = name.lastIndexOf(".");
  const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  for (let i = 0; ; i++) {
    const candidate = i === 0 ? name : `${base} copy${i > 1 ? ` ${i}` : ""}${ext}`;
    const { files, path } = locate(at, childUri(folder, candidate));
    if (!given?.has(candidate) && !(await files.exists(path))) return candidate;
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
  const entries = walk(from.files, from.path);
  // asked first: a folder that cannot be read makes no empty copy
  let next = await entries.next().catch((e) => {
    console.error(`${from.uri} cannot be read:`, e);
    throw new Refusal("cannot-copy", { from: from.uri, to: to.uri }, "Cannot copy {from} to {to}");
  });
  await to.files.mkdir(to.path);
  for (; !next.done; next = await entries.next()) {
    const e = next.value;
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
  const moves = movesOf(at);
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
                // a storage mounted there is never emptied to make room
                ...(isRoot(target)
                  ? []
                  : [
                      {
                        id: "replace",
                        label: await t("clash.replace", "Replace"),
                        variant: "destructive" as const,
                      },
                    ]),
                { id: "keep", label: await t("clash.keep", "Keep Both"), variant: "primary" },
                { id: "skip", label: await t("clash.skip", "Skip") },
              ],
            })
          ).choice as OnClash | "cancel");
        if (choice === "skip" || choice === "cancel") continue;
        if (choice === "keep")
          target = locate(at, childUri(folder.uri, await freeName(at, folder.uri, name)));
        else {
          if (isRoot(target))
            throw new Refusal("move-root", { uri: target.uri }, "{uri} is a project's root");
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
      if (move) {
        moves.moved({ from: from.uri, to: target.uri });
        await followEditors(workspace, from.uri, target.uri);
      }
      from.resource.changed();
      target.resource.changed();
      done.push(target.uri);
    }
  } finally {
    // those moved before one that failed did move
    await moves.settled();
  }
  return done;
}
