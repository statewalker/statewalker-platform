// Checkpoints (statewalker/statewalker-root#858) in the runtime half: who may take, read and
// restore them, and one taken of every project before an agent runs. The server part keeps them
// (./checkpoint-work.ts), over the project's files this half lends it.

import { type CommandScope, command, provide, type Workspace } from "@statewalker/core.sdk";
import { AgentRunHooks } from "@statewalker/fragment.assistant/api";
import { CHECKPOINTS, ListCheckpoints, RestoreCheckpoint, TakeCheckpoint } from "./api.js";
import type { Input, Operation } from "./halves.js";
import {
  accessOf,
  type GitProject,
  projectNamed,
  projectOf,
  serial,
  withProjectTree,
} from "./project.js";
import { gitOf, perform } from "./repositories.js";

/** An operation on `project`'s checkpoints, once the project's earlier ones have settled. */
const checkpointed = <O extends Operation>(project: GitProject, operation: O, input: Input<O>) =>
  serial(project.workspace, project.root, () => perform(project, operation, input));

/** The project, its checkpoints the caller's to `need`: decided at `<project>/<CHECKPOINTS>`. */
async function checkpointsOf(
  scope: CommandScope,
  name: string,
  need: "read" | "write",
): Promise<GitProject> {
  const project = projectOf(scope, await projectNamed(scope, name));
  accessOf(scope, project).assert(CHECKPOINTS, need);
  return project;
}

export const checkpointCommands = () => [
  command(ListCheckpoints, async (scope, { project, max }) => {
    const p = await checkpointsOf(scope, project, "read");
    // 1 to MAX_LOG: the input's schema says so
    return { checkpoints: await checkpointed(p, "listCheckpoints", { max: max ?? 50 }) };
  }),
  command(TakeCheckpoint, async (scope, { project, message }) => {
    const p = await checkpointsOf(scope, project, "write");
    return checkpointed(p, "takeCheckpoint", { message: message || "Checkpoint" });
  }),
  command(RestoreCheckpoint, async (scope, { project, id }) => {
    const p = await checkpointsOf(scope, project, "write");
    // it rewrites the working tree: every entry must be the caller's to write
    await withProjectTree(scope, p);
    return checkpointed(p, "restoreCheckpoint", { id });
  }),
  // before an agent's run: a checkpoint of every project, as the runtime's own work (it reads
  // every file, whatever the user sees; only restoring writes, and that is the user's)
  provide(AgentRunHooks, {
    level: "workspace",
    create: (workspace: Workspace) => ({
      async before(run: { text: string; user?: string }) {
        if (!(await gitOf(workspace).checkpoints())) return;
        // the prompt stays out: every member who reads the checkpoints sees their messages
        const message = run.user ? `Before an agent run of ${run.user}` : "Before an agent run";
        // every mount: its whole storage, whatever projects it holds
        for (const mount of workspace.storages())
          await checkpointed(projectOf({ workspace }, mount.name), "takeCheckpoint", { message });
      },
    }),
  }),
];
