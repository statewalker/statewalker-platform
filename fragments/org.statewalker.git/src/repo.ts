// A project's repository, opened on webrun-vcs as git's own layout (vcs-store-files reads and writes
// loose objects, packs, refs and the binary index as the git CLI does), in the server part only.

import { fail } from "@statewalker/core.sdk";
import { Git, type GitOptions } from "@statewalker/vcs-commands";
import type { MemoryProfile } from "@statewalker/vcs-core";
import { createGitFilesBackend, openGitLinkedWorktrees } from "@statewalker/vcs-store-files";
import type { FilesApi } from "@statewalker/webrun-files";
import { GetStatus } from "./api.js";
import { GIT_DIR } from "./project.js";

/** Opens the repository the project's `.git` holds, as git's own layout; `memory`: the limits its
 * packs are read and written within. */
export async function openRepository(
  files: FilesApi,
  name = "the project",
  options: GitOptions = {},
  gitDir = GIT_DIR,
  memory?: MemoryProfile,
): Promise<Git> {
  if (!(await files.exists(`/${gitDir}/HEAD`)))
    fail(GetStatus, "not-a-repository", { project: name });
  const { history } = await createGitFilesBackend({ files, gitDir, memory });
  await history.initialize();
  // a git directory not named `.git` (the checkpoints') has the FilesApi's root as its working
  // tree, as `core.worktree` would say
  const worktrees = await openGitLinkedWorktrees({
    files,
    gitDir,
    history,
    ...(gitDir === GIT_DIR ? {} : { currentWorkTree: "/" }),
  });
  return Git.fromWorkingCopy(await worktrees.openCurrent(), options);
}
