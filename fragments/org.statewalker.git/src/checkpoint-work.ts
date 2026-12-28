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
import type { FilesApi } from "@statewalker/webrun-files";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import { CHECKPOINTS, type Checkpoint, RestoreCheckpoint } from "./api.js";
import type { Done } from "./halves.js";
import { openRepository } from "./repo.js";
import { changedBetween } from "./work.js";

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
      const known = new Set<string>();
      for await (const c of await git.log().call()) known.add(c.id);
      if (!known.has(id))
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
};
