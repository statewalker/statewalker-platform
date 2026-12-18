// Checkpoints (statewalker/statewalker-root#858, the projects ADR's decision 13): snapshots of a
// project taken before an agent runs, in a hidden repository of the fragment's instance, never in
// the project's `.git` (cellb's sandbox history is the prior art). Its working tree is the
// project's files; its git directory is the instance's storage, mounted beside them under a name
// that is not in the project (`CompositeFilesApi`), so webrun-vcs works on one FilesApi. It leaves
// out `.git/` and `node_modules/`, and what the project's `.gitignore` ignores.
//
// Restoring a checkpoint first takes one of the present state (so a restore is undone by
// restoring that; it stages everything, so files made since are tracked), resets hard to the
// checkpoint (the working tree is the checkpoint's again, files made since removed), then commits
// that state on top of the one just taken: the history stays linear and every checkpoint in it.

import { type CommandScope, command, provide, type Workspace } from "@statewalker/core.kernel";
import { AgentRunHooks } from "@statewalker/fragment.assistant/api";
import { Git, type Git as GitApi, ResetMode } from "@statewalker/vcs-commands";
import type { FilesApi } from "@statewalker/webrun-files";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import { type FilesRpc, newFilesRpcClient } from "@statewalker/webrun-files-rpc";
import {
  CHECKPOINTS,
  type Checkpoint,
  ListCheckpoints,
  RestoreCheckpoint,
  TakeCheckpoint,
} from "./api.js";
import {
  accessOf,
  type GitProject,
  openRepository,
  projectOf,
  serial,
  withProjectTree,
} from "./repo.js";
import type { Link } from "./server.js";

/** Where the hidden repository's git directory shows in the composite (not in the project). */
const CHECKPOINTS_DIR = CHECKPOINTS;
const EXCLUDE = `/${CHECKPOINTS}/\n.git/\nnode_modules/\n`;
const AUTHOR = { name: "checkpoint", email: "checkpoint@users.noreply.statewalker" };

const enc = new TextEncoder();

/** The instance's storage as a FilesApi in the runtime (each call goes to the instance). */
export function storageOf(f: Link): FilesApi {
  const rpc = new Proxy({} as FilesRpc, {
    get:
      (_, method) =>
      (...args: unknown[]) =>
        f.server.rpc(method as keyof FilesRpc, args),
  });
  return newFilesRpcClient({ rpc });
}

/** The project's files with the hidden repository's git directory mounted beside them. */
function compositeOf(storage: FilesApi, project: GitProject): FilesApi {
  // one hidden repository per project folder, by its URI
  return new CompositeFilesApi(project.files).mount(
    `/${CHECKPOINTS_DIR}`,
    storage,
    `/${encodeURIComponent(project.root)}`,
  );
}

async function open(storage: FilesApi, project: GitProject): Promise<GitApi> {
  const files = compositeOf(storage, project);
  if (!(await files.exists(`/${CHECKPOINTS_DIR}/HEAD`))) {
    const made = await Git.init()
      .setFilesApi(files)
      .setGitDir(CHECKPOINTS_DIR)
      .setWorktree(true)
      .setInitialBranch("checkpoints")
      .call();
    made.git.close();
    await files.write(`/${CHECKPOINTS_DIR}/info/exclude`, [enc.encode(EXCLUDE)]);
  }
  return openRepository(files, project.name, {}, CHECKPOINTS_DIR);
}

/** Every change staged; a project with no file at all stages nothing (git's "pathspec '.' did
 * not match"), and its checkpoint is empty. */
async function stageAll(git: GitApi) {
  try {
    await git.add().addFilepattern(".").call();
    await git.add().addFilepattern(".").setUpdate(true).call();
  } catch (e) {
    if (!/did not match any file/.test(String((e as Error)?.message ?? e))) throw e;
  }
}

/** A new checkpoint of the project as it is now; the last one when nothing changed since. */
async function commitAll(git: GitApi, message: string): Promise<{ id: string; taken: boolean }> {
  await stageAll(git);
  const head = await git.workingCopy.getHead();
  if (head && (await git.status().call()).isClean()) return { id: head, taken: false };
  const c = await git
    .commit()
    .setMessage(message)
    .setAuthor(AUTHOR.name, AUTHOR.email)
    .setCommitter(AUTHOR.name, AUTHOR.email)
    .setAllowEmpty(true)
    .call();
  return { id: c.id, taken: true };
}

const key = (project: GitProject) => project.root;

/** Takes a checkpoint of `project` (the runtime's own work: it reads every file). */
export function takeCheckpoint(storage: FilesApi, project: GitProject, message: string) {
  return serial(project.workspace, key(project), async () => {
    const git = await open(storage, project);
    try {
      return await commitAll(git, message);
    } finally {
      git.close();
    }
  });
}

/** The project's checkpoints, the newest first. */
export function listCheckpoints(storage: FilesApi, project: GitProject, max = 50) {
  return serial(project.workspace, key(project), async (): Promise<Checkpoint[]> => {
    const files = compositeOf(storage, project);
    if (!(await files.exists(`/${CHECKPOINTS_DIR}/HEAD`))) return [];
    const git = await open(storage, project);
    try {
      if (!(await git.workingCopy.getHead())) return [];
      const out: Checkpoint[] = [];
      for await (const c of await git.log().setMaxCount(max).call())
        out.push({ id: c.id, message: c.message.trim(), at: c.author.timestamp * 1000 });
      return out;
    } finally {
      git.close();
    }
  });
}

/** Puts the project's files back as checkpoint `id` holds them; answers the checkpoint taken of
 * the state before, and the paths that changed. */
export function restoreCheckpoint(storage: FilesApi, project: GitProject, id: string) {
  return serial(project.workspace, key(project), async () => {
    const git = await open(storage, project);
    try {
      const known = new Set<string>();
      for await (const c of await git.log().call()) known.add(c.id);
      if (!known.has(id)) throw new Error(`No checkpoint "${id}" of ${project.name}`);
      const before = await commitAll(git, `Before restoring ${id.slice(0, 12)}`);
      const entries = await git.diff().setOldTree(before.id).setNewTree(id).call();
      // the files as the checkpoint has them, then the history kept whole: HEAD back on the
      // checkpoint just taken, and the restored state committed on top of it
      await git.reset().setRef(id).setMode(ResetMode.HARD).call();
      await git.reset().setRef(before.id).setMode(ResetMode.SOFT).call();
      await git
        .commit()
        .setMessage(`Restored ${id.slice(0, 12)}`)
        .setAuthor(AUTHOR.name, AUTHOR.email)
        .setCommitter(AUTHOR.name, AUTHOR.email)
        .setAllowEmpty(true)
        .call();
      const paths = entries.flatMap((e) =>
        [e.oldPath, e.newPath].filter((p): p is string => !!p && p !== "/dev/null"),
      );
      changedIn(project.workspace, project, paths);
      return { before: before.id, paths: [...new Set(paths)].sort() };
    } finally {
      git.close();
    }
  });
}

function changedIn(workspace: Workspace, project: GitProject, paths: string[]) {
  for (const path of paths) workspace.changed(`${project.root}/${path.replace(/^\/+/, "")}`);
}

/** The caller's access to `project`'s checkpoints: at `<project>/<CHECKPOINTS>`. */
function assertCheckpoints(scope: CommandScope, project: GitProject, need: "read" | "write") {
  accessOf(scope, project).assert(CHECKPOINTS, need);
}

export const checkpointCommands = (f: Link) => {
  const storage = storageOf(f);
  return [
    command(
      ListCheckpoints,
      async (scope, { project, max }) => {
        const p = projectOf(scope, project);
        assertCheckpoints(scope, p, "read");
        const n = Math.max(1, Math.min(Number(max) || 50, 1000));
        return { checkpoints: await listCheckpoints(storage, p, n) };
      },
      "Git: Checkpoints",
    ),
    command(
      TakeCheckpoint,
      async (scope, { project, message }) => {
        const p = projectOf(scope, project);
        assertCheckpoints(scope, p, "write");
        return takeCheckpoint(storage, p, String(message || "Checkpoint"));
      },
      "Git: Take a Checkpoint",
    ),
    command(
      RestoreCheckpoint,
      async (scope, { project, id }) => {
        const p = projectOf(scope, project);
        assertCheckpoints(scope, p, "write");
        // it rewrites the working tree: every entry must be the caller's to write
        await withProjectTree(scope, p);
        return restoreCheckpoint(storage, p, String(id));
      },
      "Git: Restore a Checkpoint",
    ),
    // before an agent's run: a checkpoint of every project, as the runtime's own work (it reads
    // every file, whatever the user sees; only restoring writes, and that is the user's)
    provide(AgentRunHooks, {
      level: "workspace",
      create: (workspace: Workspace) => ({
        async before(run: { text: string; user?: string }) {
          if ((await f.setting(workspace, "checkpoints")) === false) return;
          // the prompt stays out: every member who reads the checkpoints sees their messages
          const message = run.user ? `Before an agent run of ${run.user}` : "Before an agent run";
          // every mount: its whole storage, whatever projects it holds
          for (const mount of workspace.projects())
            await takeCheckpoint(storage, projectOf({ workspace }, mount.name), message);
        },
      }),
    }),
  ];
};
