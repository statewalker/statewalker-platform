// What the files commands do to files, over `ProjectFiles` (a real FilesApi per project):
// locating a URI, free names, copying and moving entries within a project or across projects
// (streamed), and keeping the open editors in step with a move or a delete.
//
// Source: statewalker-platform apps/files fragments/system.files/client/commands.ts (copy-to, move-to,
// clashes, free names, a folder never into itself, open tabs following) and packages/files.core
// (the composite's cross-mount copy). The names a folder has already are asked about once for all.

import type { CommandScope, Ctx, Resource, ResourceAccess } from "@statewalker/core.sdk";
import {
  Access,
  childUri,
  nameOf,
  parentUri,
  plainUri,
  shownPath,
  uriPath,
  Workspace,
  within,
} from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { type DialogAnswer, type DialogSpec, Workbench } from "@statewalker/system.workbench/api";
import { agentMay } from "@statewalker/system.workbench/undo";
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
export async function assertRemovable(l: Located) {
  await removable.get(l.files)?.(l.path);
}

/** Per guarded FilesApi: the same, telling its changes. */
const tellingFiles = new WeakMap<FilesApi, FilesApi>();

/** `files`, whose changes are told to the workspace at once, each by its path, as a write of the
 * runtime: what was kept of the file is read again, and builds and views hear of it. */
function telling(files: FilesApi, changed: (path: string) => void): FilesApi {
  const known = tellingFiles.get(files);
  if (known) return known;
  const own: Partial<FilesApi> = {
    async write(path, content) {
      await files.write(path, content);
      changed(path);
    },
    async mkdir(path) {
      // asked for before each file that a tool writes: a folder that is there has not changed
      const there = await files.exists(path);
      await files.mkdir(path);
      if (!there) changed(path);
    },
    async remove(path) {
      const removed = await files.remove(path);
      if (removed) changed(path);
      return removed;
    },
    async copy(from, to) {
      const copied = await files.copy(from, to);
      if (copied) changed(to);
      return copied;
    },
    async move(from, to) {
      const moved = await files.move(from, to);
      if (moved) for (const path of [from, to]) changed(path);
      return moved;
    },
  };
  const { createExclusive } = files;
  if (createExclusive)
    own.createExclusive = async (path, content) => {
      const created = await createExclusive.call(files, path, content);
      if (created) changed(path);
      return created;
    };
  const out = new Proxy(files, {
    get: (target, key) => Reflect.get(own, key) ?? Reflect.get(target, key, target),
  });
  tellingFiles.set(files, out);
  return out;
}

/** `files`, the FilesApi of the mount at `root`, as `caller` may reach it (`guard`); what it
 * changes is told at once (#996). */
export function callerFiles(
  workspace: Workspace,
  files: FilesApi,
  root: string,
  caller: string,
): FilesApi {
  const access = workspace.require(Access);
  const guarded = guard(files, root, access.of({ caller }), (uri) =>
    access.assert(uri, "write", { caller }),
  );
  return telling(guarded, (path) =>
    workspace.resource(path === "/" ? root : root + uriPath(path)).changed(),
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

/** Whether an error's message is for whoever asked: a refusal; any other is for the log. */
const said = (e: unknown): e is Error => e instanceof Refusal || e instanceof AuthError;

/** Copies an entry to another FilesApi (or the same one, where its own `copy` is used). What a
 * storage fails with is for the log: the caller learns what was not copied. */
async function copyEntry(from: Located, to: Located, kind: "file" | "directory") {
  try {
    await copyFiles(from, to, kind);
  } catch (e) {
    if (said(e)) throw e;
    console.error(`${from.uri} was not copied to ${to.uri}:`, e);
    throw new Refusal("cannot-copy", { from: from.uri, to: to.uri }, "Cannot copy {from} to {to}");
  }
}

async function copyFiles(from: Located, to: Located, kind: "file" | "directory") {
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

/** What went into a folder, and what did not though the rest did. */
export interface Transferred {
  done: string[];
  failed?: { uri: string; reason: string }[];
}

/** An entry on its way: where from, and the name it has in the folder. */
interface Entry {
  from: Located;
  kind: "file" | "directory";
  name: string;
  /** The folder had one of that name before any of them went in: what the answer is about. */
  taken: boolean;
  /** The one there can go: it is no storage mounted there, and none of them is inside it. */
  replaceable: boolean;
}

const LISTED = 5;
/** The first names of a list that may be long. */
export const listed = (names: string[]) =>
  `${names.slice(0, LISTED).join(", ")}${names.length > LISTED ? ", …" : ""}`;

/** What to do with the names a folder has already, asked once for all of them. */
async function askClash(
  at: Ctx,
  folder: Located,
  taken: Entry[],
): Promise<OnClash | "cancel" | undefined> {
  const t = at.t;
  const [first] = taken;
  if (!first) return undefined;
  const names = listed(taken.map((e) => e.name));
  const { choice } = await ask(at, {
    title:
      taken.length === 1
        ? await t("clash.title", '"{name}" exists', { name: first.name })
        : await t("upload.clash.title", "{count} of them exist already", { count: taken.length }),
    message: await t(
      "upload.clash.message",
      "{folder} already has: {names}. Replace, keep both, or skip?",
      { folder: shownPath(folder.uri), names },
    ),
    choices: [
      ...(taken.every((e) => e.replaceable)
        ? [
            {
              id: "replace",
              label: await t("clash.replace", "Replace"),
              variant: "destructive" as const,
            },
          ]
        : []),
      { id: "keep", label: await t("clash.keep", "Keep Both"), variant: "primary" },
      { id: "skip", label: await t("clash.skip", "Skip") },
    ],
  });
  return choice as OnClash | "cancel";
}

/** A hidden name beside an entry, to make or keep something there for a moment. Where the caller may
 * write no other name there, the runtime does it for them: what they may do to the entry itself is
 * asked before (`assertRemovable`). */
function besideOf(at: Ctx, target: Located): Located {
  const uri = childUri(
    parentUri(target.uri),
    `.${target.name}.${crypto.randomUUID().slice(0, 8)}.part`,
  );
  const mode = at.caller ? at.workspace.require(Access).of({ caller: at.caller })(uri) : "write";
  return locate(mode === "write" || mode === "admin" ? at : at.workspace, uri);
}

const cannotMove = (from: Located, to: Located) =>
  new Refusal("cannot-move", { from: from.uri, to: to.uri }, "Cannot move {from} to {to}");

/** Lets `place` put an entry where one is already. That one is set aside first, and goes once the
 * new one is there. When it fails, the old one is put back, or, where a part of the new one is there
 * already (S3 moves object by object), kept beside it under a free name: nothing is written over. */
async function takePlace(at: Ctx, from: Located, target: Located, place: () => Promise<boolean>) {
  const old = besideOf(at, target);
  try {
    if (!(await old.files.move(target.path, old.path))) throw cannotMove(from, target);
    if (!(await place())) throw cannotMove(from, target);
  } catch (e) {
    try {
      if (await old.files.exists(old.path)) {
        const folder = parentUri(target.uri);
        const to = (await old.files.exists(target.path))
          ? locate(
              at.workspace,
              childUri(folder, await freeName(at.workspace, folder, target.name)),
            )
          : target;
        // as the runtime: the name may be one that the caller may not write
        if (!(await locate(at.workspace, old.uri).files.move(old.path, to.path)))
          throw new Error("the storage refused the move");
      }
    } catch (error) {
      console.error(`${target.uri} is kept as ${old.uri}: it could not be put back`, error);
    }
    if (said(e)) throw e;
    console.error(`${from.uri} was not moved to ${target.uri}:`, e);
    throw cannotMove(from, target);
  }
  // it is replaced: what is left of the old one is for the log
  await old.files
    .remove(old.path)
    .catch((e) => console.error(`${old.uri} is left of the one replaced:`, e));
}

/** Moves an entry within its storage where one is already. */
async function replaceByMove(at: Ctx, from: Located, target: Located) {
  // both asked before anything goes
  await assertRemovable(from);
  await assertRemovable(target);
  await takePlace(at, from, target, () => from.files.move(from.path, target.path));
}

/** Copies an entry where one is already, which goes only once the copy is complete: it is made
 * beside it first. */
async function replaceWithCopy(at: Ctx, { from, kind }: Entry, target: Located) {
  await assertRemovable(target);
  const copy = besideOf(at, target);
  try {
    await copyEntry(from, copy, kind);
    await takePlace(at, from, target, () => copy.files.move(copy.path, target.path));
  } catch (e) {
    // what it was copied from is still there, whole
    await copy.files
      .remove(copy.path)
      .catch((error) => console.error(`${copy.uri} is left of a copy that failed:`, error));
    throw e;
  }
}

/** Throws the runtime's 403 when the caller may not write a place that something in the folder `from`
 * would have in `target`: a rule may be about a path where there is nothing yet. */
async function assertPlaces(at: Ctx, from: Located, target: Located) {
  const { caller } = at;
  if (!caller) return;
  const access = at.workspace.require(Access);
  const paths: string[] = [];
  try {
    for await (const { path } of walk(from.files, from.path)) paths.push(path);
  } catch (e) {
    if (said(e)) throw e;
    console.error(`${from.uri} cannot be read:`, e);
    throw new Refusal(
      "cannot-copy",
      { from: from.uri, to: target.uri },
      "Cannot copy {from} to {to}",
    );
  }
  for (const path of paths) {
    const inside = path.slice(from.path.length).split("/").filter(Boolean);
    access.assert(
      inside.reduce((folder, name) => childUri(folder, name), target.uri),
      "write",
      { caller },
    );
  }
}

/** Names that a storage may take for one: some tell no upper case nor accents' forms apart. */
const nameKey = (name: string) => plainUri(name).normalize("NFC").toLowerCase();

/** Puts one entry in `folder` (`written`: the names those before it took), moved when `moves` is there to tell of it; its URI there, none when
 * it is left out. */
async function put(
  at: Ctx,
  folder: Located,
  entry: Entry,
  moves: ReturnType<typeof movesOf> | undefined,
  choice: OnClash | "cancel" | undefined,
  written: ReadonlySet<string>,
): Promise<string | undefined> {
  const { workspace } = at;
  const { from, kind } = entry;
  const sameProject = from.resource.mount === folder.resource.mount;
  let target = locate(at, childUri(folder.uri, entry.name));
  if (entry.taken && (choice === "skip" || choice === "cancel")) return undefined;
  // looked at again: what a question or the entries before it took their time for may have changed it
  if (!(await kindOf(from))) throw new Refusal("not-found", { uri: from.uri }, "No {uri}");
  const taken = await target.files.exists(target.path);
  // the answer is about what was there: never about one of them that has just gone in
  const replace = taken && entry.taken && choice === "replace" && !written.has(nameKey(entry.name));
  if (taken && !replace)
    target = locate(at, childUri(folder.uri, await freeName(at, folder.uri, entry.name)));
  if (replace && isRoot(target))
    throw new Refusal("move-root", { uri: target.uri }, "{uri} is a project's root");
  if (replace && !entry.replaceable)
    throw moves
      ? cannotMove(from, target)
      : new Refusal(
          "cannot-copy",
          { from: from.uri, to: target.uri },
          "Cannot copy {from} to {to}",
        );
  if (kind === "directory") await assertPlaces(at, from, target);
  if (moves && sameProject) {
    if (replace) await replaceByMove(at, from, target);
    else if (!(await from.files.move(from.path, target.path))) throw cannotMove(from, target);
  } else {
    if (replace) await replaceWithCopy(at, entry, target);
    else {
      try {
        await copyEntry(from, target, kind);
      } catch (e) {
        // half a file is none
        if (kind === "file") await target.files.remove(target.path).catch(() => {});
        throw e;
      }
    }
    if (moves) await from.files.remove(from.path);
  }
  if (replace) await closeEditors(workspace, target.uri);
  if (moves) {
    moves.moved({ from: from.uri, to: target.uri });
    await followEditors(workspace, from.uri, target.uri);
  }
  from.resource.changed();
  target.resource.changed();
  return target.uri;
}

/**
 * Copies or moves each entry of `sources` into the folder `to`. Returns the URIs written, and what
 * could not be: one that fails leaves the others to go on, and the user is told; when nothing went,
 * its failure is thrown. Names taken in `to` are `onClash`'s, or asked about once for all; a copy
 * into its own folder takes a free name; a move into its own folder does nothing; a folder never
 * goes into itself; and none of them ever replaces another one.
 */
export async function transfer(
  at: Ctx,
  sources: string[],
  to: string,
  move: boolean,
  onClash?: OnClash,
): Promise<Transferred> {
  const folder = locate(at, to);
  if ((await kindOf(folder)) !== "directory")
    throw new Refusal("not-a-folder", { uri: to }, "{uri} is not a folder");
  const moves = movesOf(at);
  const done: string[] = [];
  const errors: { uri: string; error: unknown }[] = [];
  /** Runs one entry's step; its failure is kept. */
  const each = async <T>(uri: string, step: () => Promise<T>) => {
    try {
      return await step();
    } catch (error) {
      errors.push({ uri, error });
      return undefined;
    }
  };
  /** In its one spelling; one that leads nowhere is told of below, with the others. */
  const spelled = (uri: string) => {
    try {
      return locate(at, uri).uri;
    } catch {
      return uri;
    }
  };
  const entries: Entry[] = [];
  // each once; what is inside a folder that moves too goes with it
  const uris = [...new Set(sources.map(spelled))].filter(
    (uri, _, all) => !move || !all.some((other) => other !== uri && within(uri, other)),
  );
  for (const uri of uris)
    await each(uri, async () => {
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
        if (move) return;
        name = await freeName(at, folder.uri, name);
      }
      const target = locate(at, childUri(folder.uri, name));
      entries.push({
        from,
        kind,
        name,
        taken: await target.files.exists(target.path),
        replaceable:
          !isRoot(target) && !uris.some((source) => within(nameKey(source), nameKey(target.uri))),
      });
    });
  const taken = entries.filter((e) => e.taken);
  // those that can't be replaced are refused below
  const lost = taken.filter((e) => e.replaceable);
  if (onClash === "replace" && lost.length)
    await agentMay(at, async () => ({
      title: await at.t("clash.ask", "Replace files in {folder}?", {
        folder: shownPath(folder.uri),
      }),
      message: await at.t("clash.ask.message", "An agent asks to replace: {names}.", {
        names: listed(lost.map((e) => e.name)),
      }),
      yes: await at.t("clash.replace", "Replace"),
    }));
  const choice = onClash ?? (await askClash(at, folder, taken));
  const written = new Set<string>();
  try {
    for (const entry of entries) {
      const uri = await each(entry.from.uri, () =>
        put(at, folder, entry, move ? moves : undefined, choice, written),
      );
      if (!uri) continue;
      done.push(uri);
      written.add(nameKey(nameOf(uri)));
    }
  } finally {
    // those moved before one that failed did move
    await moves.settled();
  }
  if (!errors.length) return { done };
  if (!done.length) throw errors[0]?.error;
  const names = listed(errors.map(({ uri }) => nameOf(uri)));
  at.get(Workbench).notify(
    "warning",
    move
      ? await at.t("moved.some", "{done} of {count} moved. Not moved: {names}", {
          done: done.length,
          count: done.length + errors.length,
          names,
        })
      : await at.t("copied.some", "{done} of {count} copied. Not copied: {names}", {
          done: done.length,
          count: done.length + errors.length,
          names,
        }),
  );
  return {
    done,
    failed: errors.map(({ uri, error }) => {
      if (!said(error)) console.error(`${uri} did not go to ${folder.uri}:`, error);
      return { uri, reason: said(error) ? error.message : "Something went wrong" };
    }),
  };
}
