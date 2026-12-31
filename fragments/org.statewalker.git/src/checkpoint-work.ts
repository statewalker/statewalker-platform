// Checkpoints (statewalker/statewalker-root#858, the projects ADR's decision 13): snapshots of a
// project taken before an agent runs, in a hidden repository of the fragment's instance, never in
// the project's `.git` (cellb's sandbox history is the prior art). In the server part: the
// repository's working tree is the project's files, as the runtime half lends them; its git
// directory is the instance's own storage, mounted beside them under a name that is not in the
// project (`CompositeFilesApi`), so webrun-vcs works on one FilesApi. It leaves out `.git/` and
// `node_modules/`, and what the project's `.gitignore` ignores.
//
// Restoring a checkpoint first takes one of the present state (so a restore is undone by
// restoring that; it stages everything, so files made since are tracked), resets hard to the
// checkpoint (the working tree is the checkpoint's again, files made since removed), then commits
// that state on top of the one just taken: the history stays linear and every checkpoint in it.

import { fail } from "@statewalker/core.sdk";
import { Git, ResetMode } from "@statewalker/vcs-commands";
import { createIgnoreManager } from "@statewalker/vcs-working-tree";
import type { FilesApi } from "@statewalker/webrun-files";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import { CHECKPOINTS, type Checkpoint, RestoreCheckpoint } from "./api.js";
import type { Done } from "./halves.js";
import { openRepository } from "./repo.js";
import { changedBetween, operations } from "./work.js";

const EXCLUDE = `/${CHECKPOINTS}/\n.git/\nnode_modules/\n`;
const AUTHOR = { name: "checkpoint", email: "checkpoint@users.noreply.statewalker" };

const enc = new TextEncoder();

/** A project whose checkpoints are worked on. */
export interface Checkpointed {
  files: FilesApi;
  project: string;
  /** Its folder's URI: it has one hidden repository in the `storage`. */
  root: string;
  storage: FilesApi;
  /** Gives the bytes of a file, in parts. */
  give(part: Uint8Array): Promise<void>;
}

/** The project's files with the hidden repository's git directory mounted beside them. */
const compositeOf = ({ files, storage, root }: Checkpointed): FilesApi =>
  new CompositeFilesApi(files).mount(`/${CHECKPOINTS}`, storage, `/${encodeURIComponent(root)}`);

/** Runs `fn` on the project's hidden repository, made when there is none. */
async function withCheckpoints<T>(at: Checkpointed, fn: (git: Git) => Promise<T>): Promise<T> {
  const files = compositeOf(at);
  if (!(await files.exists(`/${CHECKPOINTS}/HEAD`))) {
    const made = await Git.init()
      .setFilesApi(files)
      .setGitDir(CHECKPOINTS)
      .setWorktree(true)
      .setInitialBranch("checkpoints")
      .call();
    made.git.close();
    await files.write(`/${CHECKPOINTS}/info/exclude`, [enc.encode(EXCLUDE)]);
  }
  const git = await openRepository(files, at.project, {}, CHECKPOINTS);
  try {
    return await fn(git);
  } finally {
    git.close();
  }
}

/** Every change staged; a project with no file at all stages nothing (git's "pathspec '.' did
 * not match"), and its checkpoint is empty. */
async function stageAll(git: Git) {
  try {
    await git.add().addFilepattern(".").call();
    await git.add().addFilepattern(".").setUpdate(true).call();
  } catch (e) {
    if (!/did not match any file/.test(String((e as Error)?.message ?? e))) throw e;
  }
}

const commit = async (git: Git, message: string) =>
  (
    await git
      .commit()
      .setMessage(message)
      .setAuthor(AUTHOR.name, AUTHOR.email)
      .setCommitter(AUTHOR.name, AUTHOR.email)
      .setAllowEmpty(true)
      .call()
  ).id;

/** A new checkpoint of the project as it is now; the last one when nothing changed since. */
async function commitAll(git: Git, message: string): Promise<{ id: string; taken: boolean }> {
  await stageAll(git);
  const head = await git.workingCopy.getHead();
  if (head && (await git.status().call()).isClean()) return { id: head, taken: false };
  return { id: await commit(git, message), taken: true };
}

/** Whether every one of `ids` is a checkpoint of the project. */
async function areKnown(git: Git, ids: readonly string[]): Promise<boolean> {
  const wanted = new Set(ids);
  if (!(await git.workingCopy.getHead())) return false;
  for await (const c of await git.log().call()) {
    wanted.delete(c.id);
    if (!wanted.size) return true;
  }
  return !wanted.size;
}

/** The text of `path` as checkpoint `id` holds it. */
async function textIn(at: Checkpointed, git: Git, path: string, id: string) {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const give = async (part: Uint8Array) => void parts.push(new Uint8Array(part));
  const repo = { git, files: at.files, project: at.project, give };
  const { value } = await operations.file(repo, { path, version: id });
  return value ? new Blob(parts).text() : undefined;
}

/** The paths that differ between two checkpoints. One that only `to` holds, and that the rules of
 * `from` ignored, was there or not, nobody knows: it is not told, so that no undo removes it. */
async function differing(at: Checkpointed, git: Git, from: string, to: string): Promise<string[]> {
  const changed = [...new Set(await changedBetween(git, from, to))].sort();
  const isRules = (path: string) => /(^|\/)\.gitignore$/.test(path);
  if (!changed.some(isRules)) return changed;
  const ignored = createIgnoreManager();
  const folders = new Set(changed.flatMap((path) => foldersOf(path)));
  for (const folder of [...folders].sort()) {
    const text = await textIn(at, git, folder ? `${folder}/.gitignore` : ".gitignore", from);
    if (text) ignored.addIgnoreFile(folder, text);
  }
  const kept: string[] = [];
  for (const path of changed) {
    const isOut =
      foldersOf(path).some((folder) => folder && ignored.isIgnored(folder, true)) ||
      ignored.isIgnored(path, false);
    if (!isOut || (await textIn(at, git, path, from)) !== undefined) kept.push(path);
  }
  return kept;
}

/** The folders above `path`, the project's own ("") first. */
const foldersOf = (path: string): string[] =>
  path.split("/").map((_, i, names) => names.slice(0, i).join("/"));

/** The most files in the place of one that are looked at: with more of them it stays as it is. */
const MOST_IN_PLACE = 1000;
/** The files that stand where the file `path` was: those of a folder of its name, or a file of the
 * name of a folder above it. Undefined when one of them is in no checkpoint, as what git ignores: it
 * would be lost. */
async function inPlaceOf(at: Checkpointed, git: Git, path: string, now: string) {
  const found: string[] = [];
  for (const folder of foldersOf(path).slice(1))
    if ((await at.files.stats(`/${folder}`))?.kind === "file") found.push(folder);
  if ((await at.files.stats(`/${path}`))?.kind === "directory")
    for await (const file of at.files.list(`/${path}`, { recursive: true })) {
      if (file.kind === "file") found.push(file.path.replace(/^\/+/, ""));
      if (found.length > MOST_IN_PLACE) return undefined;
    }
  for (const file of found) if ((await textIn(at, git, file, now)) === undefined) return undefined;
  return found;
}

/** The operations on a project's checkpoints. */
export const checkpoints = {
  takeCheckpoint: async (at: Checkpointed, { message }: { message: string }) => ({
    value: await withCheckpoints(at, (git) => commitAll(git, message)),
  }),

  /** The newest first. */
  listCheckpoints: async (
    at: Checkpointed,
    { max }: { max: number },
  ): Promise<Done<Checkpoint[]>> => {
    if (!(await compositeOf(at).exists(`/${CHECKPOINTS}/HEAD`))) return { value: [] };
    const value = await withCheckpoints(at, async (git) => {
      const out: Checkpoint[] = [];
      if (!(await git.workingCopy.getHead())) return out;
      for await (const c of await git.log().setMaxCount(max).call())
        out.push({ id: c.id, message: c.message.trim(), at: c.author.timestamp * 1000 });
      return out;
    });
    return { value };
  },

  /** Puts the project's files back as checkpoint `id` holds them; answers the checkpoint taken of
   * the state before, and the paths that changed. */
  restoreCheckpoint: (at: Checkpointed, { id }: { id: string }) =>
    withCheckpoints(at, async (git) => {
      if (!(await areKnown(git, [id])))
        fail(RestoreCheckpoint, "unknown-checkpoint", { id, project: at.project });
      const before = await commitAll(git, `Before restoring ${id.slice(0, 12)}`);
      const changed = await changedBetween(git, before.id, id);
      // the files as the checkpoint has them, then the history kept whole: HEAD back on the
      // checkpoint just taken, and the restored state committed on top of it
      await git.reset().setRef(id).setMode(ResetMode.HARD).call();
      await git.reset().setRef(before.id).setMode(ResetMode.SOFT).call();
      await commit(git, `Restored ${id.slice(0, 12)}`);
      return { value: { before: before.id, paths: [...new Set(changed)].sort() }, changed };
    }),

  /** The paths that differ between two checkpoints. */
  changedCheckpoints: async (at: Checkpointed, { from, to }: { from: string; to: string }) => ({
    value: await withCheckpoints(at, (git) => differing(at, git, from, to)),
  }),

  /** Puts back, of the files at `paths`, those that differ between the checkpoints `from` and `to` as
   * `from` holds them, after a checkpoint of the present state. A file that is no longer as `to` holds
   * it, or is among `shared`, is put back only when it is among `over`: `since` names those in neither `over` nor `leave`,
   * and then nothing is done, as with `dry`. So it is with what stands in the place of a file now (a
   * folder's files, or a file named as its folder): they go only when they are among `over`, and the
   * file is not put back otherwise, nor ever over one among `locked` or in no checkpoint. No value: a checkpoint is not known. */
  undoCheckpoints: async (
    at: Checkpointed,
    {
      from,
      to,
      dry,
      ...given
    }: {
      from: string;
      to: string;
      paths: string[];
      shared: string[];
      over: string[];
      leave: string[];
      locked: string[];
      dry: boolean;
    },
  ): Promise<
    Done<{ since: string[]; paths: string[]; before: string; after: string } | undefined>
  > =>
    withCheckpoints(at, async (git) => {
      if (!(await areKnown(git, [from, to]))) return { value: undefined };
      const now = await commitAll(git, `Before undoing ${to.slice(0, 12)}`);
      const differs = async (a: string, b: string) => new Set(await changedBetween(git, a, b));
      const mine = new Set(given.paths);
      const [turn, still, later] = [
        await differs(from, to),
        await differs(from, now.id),
        await differs(to, now.id),
      ];
      const open = [...turn].filter((path) => mine.has(path) && still.has(path)).sort();
      for (const path of given.shared) later.add(path);
      const over = new Set(given.over);
      const leave = new Set(given.leave);
      const asked = new Set(
        open.filter((path) => later.has(path) && !over.has(path) && !leave.has(path)),
      );
      const wanted = open.filter((path) => !later.has(path) || !leave.has(path) || over.has(path));
      // what goes first: where a file became a folder, the file has its place again
      const gone: string[] = [];
      const back: string[] = [];
      for (const path of wanted)
        if ((await textIn(at, git, path, from)) !== undefined) back.push(path);
        else if (!asked.has(path)) gone.push(path);
      const going = new Set([...gone, ...over]);
      const locked = new Set(given.locked);
      const put: string[] = [];
      const replaced: string[] = [];
      for (const path of back) {
        const there = await inPlaceOf(at, git, path, now.id);
        if (!there || there.some((file) => locked.has(file))) {
          asked.delete(path);
          continue;
        }
        const theirs = there.filter((file) => !going.has(file));
        for (const file of theirs) if (!leave.has(file)) asked.add(file);
        // (all is asked at once: the file itself too, when it changed)
        if (theirs.length || asked.has(path)) continue;
        put.push(path);
        replaced.push(...there);
      }
      const since = [...asked].sort();
      const paths = [...gone, ...put].sort();
      const value = { since, paths, before: now.id, after: now.id };
      if (dry || since.length || !paths.length) return { value };
      for (const some of [gone, put]) {
        if (!some.length) continue;
        const restore = git.restore().setSource(from).setStaged(true).setWorktree(true);
        for (const path of some) restore.addPath(`:(literal)${path}`);
        await restore.call();
      }
      const after = await commit(git, `Undid ${to.slice(0, 12)}`);
      return { value: { ...value, after }, changed: [...new Set([...paths, ...replaced])] };
    }),

  /** Gives the bytes of `path` as a checkpoint holds it; whether it does. */
  checkpointFile: (at: Checkpointed, { path, id }: { path: string; id: string }) =>
    withCheckpoints(at, async (git) =>
      (await areKnown(git, [id]))
        ? operations.file(
            { git, files: at.files, project: at.project, give: at.give },
            { path, version: id },
          )
        : { value: false },
    ),
};
